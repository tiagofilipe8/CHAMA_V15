const { query } = require('../db');
const notify = require('./notify');
const settingsStore = require('./settingsStore');
const inventario = require('./inventario');

// Manutenção programada (preventiva) que chegou no dia.
//   (22/12/2026) A Central abre o chamado de manutenção sozinha, no local do equipamento: vai para o técnico responsável
//   pelo local e a conta do local acompanha. Só abre das 7h às 18h, para não nascer de madrugada com o prazo correndo.
//   Quando não dá para abrir (periférico, item fora de uso, desligado em Configurações), a equipe recebe o aviso de sempre.
let timer = null;
let running = false;
const POR_VEZ = 20;

async function quemAbre() {
  const { USER_SELECT } = require('../middleware/auth');
  return (await query(`${USER_SELECT} WHERE u.active AND u.role = 'admin' ORDER BY u.id LIMIT 1`)).rows[0] || null;
}

// devolve { id } do chamado aberto, { jaEmManutencao: true } ou { erro }
async function abrirChamado(a, admin) {
  const { perfilDaEmpresa } = require('../routes/optionProfiles');
  const tickets = require('../routes/tickets'); // só aqui dentro: as rotas também usam os serviços
  const pelaTela = require('./pelaTela');
  const perfil = await perfilDaEmpresa(a.entity_id);
  const cat = (await query(
    `SELECT id FROM categories WHERE kind = 'simple' AND active AND is_manutencao AND COALESCE(profile_id, 0) = COALESCE($1::bigint, 0)
      ORDER BY sort_order, id LIMIT 1`, [perfil])).rows[0];
  if (!cat) return { erro: 'a empresa não tem o tipo Solicitar manutenção' };
  const servico = String(a.next_maintenance_notes || '').trim() || 'manutenção preventiva';
  const r = await pelaTela(tickets.criarChamado, admin, {
    title: `Manutenção programada: ${a.name}${a.asset_tag ? ` (${a.asset_tag})` : ''}`.slice(0, 200),
    description: `${servico}\n\nMarcada para ${a.data_br}. Este chamado foi aberto pela Central, na data que estava no cadastro do equipamento.`,
    simple_category_id: cat.id, entity_id: a.entity_id, location_id: a.location_id, asset_id: a.id, priority: 1,
    contato_nome: 'Manutenção programada',
  }, {}, { semLocalOk: !a.location_id });
  if (r.status === 201) {
    if (r.body.manutencao_id) await query('UPDATE manutencoes SET programada_para = $2 WHERE id = $1', [r.body.manutencao_id, a.data_iso]);
    return { id: r.body.id };
  }
  if (r.status === 409) return { jaEmManutencao: true };
  return { erro: r.body?.error || `resposta ${r.status}` };
}

async function avisarEquipe(a, staff) {
  const title = `Manutenção vencida — ${a.name}`;
  const message =
    `A manutenção programada do ativo "${a.name}"` +
    `${a.asset_tag ? ` (${a.asset_tag})` : ''} venceu em ${a.data_br}` +
    ` (${a.days_overdue} dia(s) de atraso).\n` +
    `Empresa: ${a.entity_name}\n` +
    `Local: ${a.local_nome || a.location || '—'}${a.department ? ' · ' + a.department : ''}` +
    (a.next_maintenance_notes ? `\nServiço: ${a.next_maintenance_notes}` : '');
  for (const u of staff) await notify.createInApp(u.id, title, message, null).catch(() => {});
}

async function checkMaintenanceAlerts({ aQualquerHora = false } = {}) {
  if (running) return null;
  running = true;
  const feito = { abertos: 0, avisos: 0 };
  try {
    if (!(await inventario.ligado())) return feito; // (22/12/2026) inventário desligado: a data fica guardada e vale quando ele voltar
    const { rows } = await query(
      `SELECT a.id, a.name, a.asset_tag, a.next_maintenance_notes, a.location, a.department, a.entity_id,
              to_char(a.next_maintenance_date, 'DD/MM/YYYY') AS data_br, a.next_maintenance_date::text AS data_iso,
              CASE WHEN l.active THEN a.location_id END AS location_id, l.name AS local_nome, e.name AS entity_name,
              (CURRENT_DATE - a.next_maintenance_date)::int AS days_overdue,
              EXTRACT(HOUR FROM now()) BETWEEN 7 AND 17 AS em_horario
       FROM assets a
       JOIN entities e ON e.id = a.entity_id
       LEFT JOIN locations l ON l.id = a.location_id
       WHERE a.next_maintenance_date IS NOT NULL
         AND a.next_maintenance_date <= CURRENT_DATE
         AND a.status NOT IN ('DISPOSED', 'LOST')
         AND (a.maintenance_alert_notified_date IS NULL
              OR a.maintenance_alert_notified_date < a.next_maintenance_date)
       ORDER BY a.next_maintenance_date ASC
       LIMIT ${POR_VEZ}`);
    if (!rows.length || !(aQualquerHora || rows[0].em_horario)) return feito;

    const abre = (await settingsStore.getAll())['manutencao.abrir_chamado'] !== false;
    const admin = abre ? await quemAbre() : null;
    const staff = await notify.getAdminsAndTechs();
    for (const a of rows) {
      const r = admin ? await abrirChamado(a, admin).catch((e) => ({ erro: e.message })) : { erro: null };
      if (r.id) feito.abertos += 1;
      else if (!r.jaEmManutencao) {
        if (r.erro) console.log(`[manutencao] ${a.asset_tag || a.name}: não abriu o chamado (${r.erro}); a equipe foi avisada`);
        await avisarEquipe(a, staff); feito.avisos += 1;
      }
      await query('UPDATE assets SET maintenance_alert_notified_date = next_maintenance_date WHERE id = $1', [a.id]);
    }
    console.log(`[manutencao] vencidas: ${feito.abertos} chamado(s) aberto(s), ${feito.avisos} aviso(s)`);
  } catch (e) {
    console.error('[manutencao] erro:', e.message);
  } finally {
    running = false;
  }
  return feito;
}

function startScheduler() {
  if (timer) return;
  timer = setInterval(checkMaintenanceAlerts, 5 * 60 * 1000);
  if (timer.unref) timer.unref();
  setTimeout(() => checkMaintenanceAlerts(), 3000);
}

module.exports = { checkMaintenanceAlerts, startScheduler };
