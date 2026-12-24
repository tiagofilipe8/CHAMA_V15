-- =====================================================================
-- Schema do sistema de Ordens de Servico (inspirado no modelo do GLPI)
-- PostgreSQL
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------
-- Entidades (empresas/clientes atendidos - equivalente a "Entities" do GLPI)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS entities (
    id          BIGSERIAL PRIMARY KEY,
    name        TEXT        NOT NULL UNIQUE,
    description TEXT,
    email       TEXT,
    phone       TEXT,
    address     TEXT,
    logo        TEXT,
    sla_days    INTEGER     NOT NULL DEFAULT 0,
    sla_hours   INTEGER     NOT NULL DEFAULT 0,
    active      BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Migracao para bancos ja existentes
ALTER TABLE entities ADD COLUMN IF NOT EXISTS logo TEXT;
ALTER TABLE entities ADD COLUMN IF NOT EXISTS sla_days INTEGER NOT NULL DEFAULT 0;
ALTER TABLE entities ADD COLUMN IF NOT EXISTS sla_hours INTEGER NOT NULL DEFAULT 0;

-- ---------------------------------------------------------------------
-- Usuarios (tecnicos internos + clientes)
-- roles: admin | technician | client
-- client_level: 1 = requisitante (abre/gerencia apenas os proprios chamados)
--               2 = gestor (abre/gerencia todos os chamados da entidade,
--                   aprova/reprova solucoes, insere notas/instrucoes)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id            BIGSERIAL PRIMARY KEY,
    username      TEXT        NOT NULL UNIQUE,
    password_hash TEXT        NOT NULL,
    name          TEXT        NOT NULL,
    email         TEXT        UNIQUE,
    phone         TEXT,
    role          TEXT        NOT NULL DEFAULT 'client'
                  CHECK (role IN ('admin', 'technician', 'client')),
    client_level  SMALLINT    NOT NULL DEFAULT 1 CHECK (client_level IN (1, 2)),
    entity_id     BIGINT      REFERENCES entities(id) ON DELETE SET NULL,
    active        BOOLEAN     NOT NULL DEFAULT TRUE,
    last_login    TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_users_entity   ON users(entity_id);
CREATE INDEX IF NOT EXISTS idx_users_role     ON users(role);

-- ---------------------------------------------------------------------
-- Categorias de chamados
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS categories (
    id        BIGSERIAL PRIMARY KEY,
    name      TEXT    NOT NULL,
    parent_id BIGINT REFERENCES categories(id) ON DELETE SET NULL,
    active    BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Chamados (ordens de servico)
-- status:  1 novo | 2 atribuido | 3 em andamento | 4 pendente
--          5 resolvido | 6 fechado | 7 cancelado
-- priority:1 baixa | 2 media | 3 alta | 4 urgente
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tickets (
    id                       BIGSERIAL PRIMARY KEY,
    number                   TEXT UNIQUE,
    title                    TEXT        NOT NULL,
    description              TEXT        NOT NULL,
    status                   SMALLINT    NOT NULL DEFAULT 1
                             CHECK (status BETWEEN 1 AND 7),
    priority                 SMALLINT    NOT NULL DEFAULT 2
                             CHECK (priority BETWEEN 1 AND 4),
    category_id              BIGINT      REFERENCES categories(id) ON DELETE SET NULL,
    entity_id                BIGINT      NOT NULL REFERENCES entities(id),
    requester_id             BIGINT      NOT NULL REFERENCES users(id),
    assigned_user_id         BIGINT      REFERENCES users(id) ON DELETE SET NULL,
    approval_status          TEXT        NOT NULL DEFAULT 'none'
                             CHECK (approval_status IN
                               ('none','pending','approved','rejected')),
    approval_requested_by_id BIGINT      REFERENCES users(id) ON DELETE SET NULL,
    approval_responded_by_id BIGINT      REFERENCES users(id) ON DELETE SET NULL,
    approval_comment         TEXT,
    approval_requested_at    TIMESTAMPTZ,
    approval_responded_at    TIMESTAMPTZ,
    due_at                   TIMESTAMPTZ,
    closed_at                TIMESTAMPTZ,
    created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tickets_entity       ON tickets(entity_id);
CREATE INDEX IF NOT EXISTS idx_tickets_status       ON tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_assigned     ON tickets(assigned_user_id);
CREATE INDEX IF NOT EXISTS idx_tickets_requester    ON tickets(requester_id);
CREATE INDEX IF NOT EXISTS idx_tickets_updated      ON tickets(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_tickets_created      ON tickets(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tickets_open_status  ON tickets(entity_id, status)
                        WHERE status NOT IN (6, 7);

-- ---------------------------------------------------------------------
-- Historico / timeline dos chamados
-- kind: comment | note | system | approval
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ticket_messages (
    id         BIGSERIAL PRIMARY KEY,
    ticket_id  BIGINT      NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    user_id    BIGINT      NOT NULL REFERENCES users(id),
    kind       TEXT        NOT NULL DEFAULT 'comment'
               CHECK (kind IN ('comment','note','system','approval')),
    content    TEXT        NOT NULL,
    new_status SMALLINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_messages_ticket ON ticket_messages(ticket_id, created_at);

-- ---------------------------------------------------------------------
-- Anexos dos chamados
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ticket_attachments (
    id          BIGSERIAL PRIMARY KEY,
    ticket_id   BIGINT      NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    file_name   TEXT        NOT NULL,
    storage_path TEXT       NOT NULL,
    mime_type   TEXT,
    file_size   BIGINT,
    uploaded_by BIGINT      REFERENCES users(id),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ticket_att_ticket ON ticket_attachments(ticket_id);

-- ---------------------------------------------------------------------
-- Historico de status (auditoria)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ticket_status_history (
    id          BIGSERIAL PRIMARY KEY,
    ticket_id   BIGINT      NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    old_status  SMALLINT,
    new_status  SMALLINT    NOT NULL,
    user_id     BIGINT      REFERENCES users(id),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Configuracoes do sistema (chave / valor)
-- Ex.: logo, background, nome da empresa, SMTP, WhatsApp, toggles
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS settings (
    key        TEXT PRIMARY KEY,
    value      TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Log de notificacoes enviadas (e-mail / WhatsApp)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notification_log (
    id         BIGSERIAL PRIMARY KEY,
    ticket_id  BIGINT REFERENCES tickets(id) ON DELETE SET NULL,
    channel    TEXT        NOT NULL CHECK (channel IN ('email','whatsapp')),
    event      TEXT        NOT NULL,
    recipient  TEXT        NOT NULL,
    subject    TEXT,
    status     TEXT        NOT NULL DEFAULT 'sent'
               CHECK (status IN ('pending','sent','error','disabled','skipped')),
    error      TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notiflog_created ON notification_log(created_at DESC);

-- ---------------------------------------------------------------------
-- Notificacoes in-app (painel / sino)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inapp_notifications (
    id         BIGSERIAL PRIMARY KEY,
    user_id    BIGINT   NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ticket_id  BIGINT   REFERENCES tickets(id) ON DELETE SET NULL,
    title      TEXT     NOT NULL,
    message    TEXT     NOT NULL,
    is_read    BOOLEAN  NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inapp_user ON inapp_notifications(user_id, is_read);

-- =====================================================================
-- Etapa 1 (Grupo Beija-Flor / ORCIM)
-- Perfis, postos, observadores, urgencia, categorias simples x complexas,
-- data de necessidade x previsao, historico completo e notas internas.
-- Todas as alteracoes sao idempotentes (podem rodar varias vezes).
-- =====================================================================

-- Perfis:
--   admin       = Administrador Mestre (todas as empresas)
--   admin_local = Administrador Local (somente a propria empresa)
--   moderator   = Moderador (triagem: atribui tecnico, categoria, urgencia,
--                 previsao e observadores)
--   technician  = Tecnico
--   client      = client_level 1 -> Usuario | client_level 2 -> Gestor
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
    CHECK (role IN ('admin', 'admin_local', 'moderator', 'technician', 'client'));

-- Localizacoes / postos (cada posto pertence a uma empresa)
CREATE TABLE IF NOT EXISTS locations (
    id          BIGSERIAL PRIMARY KEY,
    entity_id   BIGINT      NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    name        TEXT        NOT NULL,
    code        TEXT,
    address     TEXT,
    city        TEXT,
    state       TEXT,
    active      BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_locations_entity ON locations(entity_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_locations_entity_name ON locations(entity_id, lower(name));

-- Usuario: posto principal
ALTER TABLE users ADD COLUMN IF NOT EXISTS location_id BIGINT REFERENCES locations(id) ON DELETE SET NULL;

-- Gestor: empresas adicionais que acompanha (alem da empresa principal)
CREATE TABLE IF NOT EXISTS user_entities (
    user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    entity_id  BIGINT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, entity_id)
);

-- Categorias
--   kind = 'complex' -> arvore detalhada (ex.: Rede > Problemas de conexao > DNS)
--   kind = 'simple'  -> lista facil para o usuario, com icone. Cada simples
--                       aponta (maps_to_id) para uma complexa: o chamado e
--                       sempre gravado na complexa, entao os dados ficam iguais
--                       para todas as empresas.
ALTER TABLE categories ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS examples TEXT;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS icon TEXT;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'complex';
ALTER TABLE categories DROP CONSTRAINT IF EXISTS categories_kind_check;
ALTER TABLE categories ADD CONSTRAINT categories_kind_check CHECK (kind IN ('complex', 'simple'));
ALTER TABLE categories ADD COLUMN IF NOT EXISTS maps_to_id BIGINT REFERENCES categories(id) ON DELETE SET NULL;

-- Empresa: modo de categorias mostrado aos usuarios dela.
-- Empresas que ja existiam continuam no modo complexo; novas comecam no simples.
ALTER TABLE entities ADD COLUMN IF NOT EXISTS category_mode TEXT NOT NULL DEFAULT 'complex';
ALTER TABLE entities ALTER COLUMN category_mode SET DEFAULT 'simple';
ALTER TABLE entities DROP CONSTRAINT IF EXISTS entities_category_mode_check;
ALTER TABLE entities ADD CONSTRAINT entities_category_mode_check CHECK (category_mode IN ('simple', 'complex'));

-- Niveis de urgencia (o administrador pode criar outros).
-- priority = prioridade interna equivalente (1 baixa .. 4 urgente), usada no SLA/painel.
CREATE TABLE IF NOT EXISTS impact_levels (
    id          BIGSERIAL PRIMARY KEY,
    name        TEXT     NOT NULL UNIQUE,
    description TEXT,
    examples    TEXT,
    priority    SMALLINT NOT NULL DEFAULT 2 CHECK (priority BETWEEN 1 AND 4),
    sort_order  INTEGER  NOT NULL DEFAULT 0,
    active      BOOLEAN  NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO impact_levels (name, description, examples, priority, sort_order)
SELECT v.* FROM (VALUES
  ('Requisição', 'Pedido ou solicitação. Nada está parado.',
   'Criar e-mail; solicitar material; configurar PC novo; instalar programa', 1::smallint, 1),
  ('Operação prejudicada', 'Dá para trabalhar, mas com dificuldade.',
   'Internet lenta; impressora com defeito; computador lento; existe outro equipamento disponível', 2::smallint, 2),
  ('Parada iminente', 'Ainda funciona, mas pode parar a qualquer momento.',
   'Nobreak apitando; equipamento falhando; certificado vencendo', 3::smallint, 3),
  ('Operação parada', 'Não é possível trabalhar ou vender.',
   'PDV parado; pagamento impossível; nota fiscal bloqueada; sem internet', 4::smallint, 4)
) AS v(name, description, examples, priority, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM impact_levels);

-- Chamado: posto, urgencia, datas, moderador e categoria simples escolhida
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS location_id BIGINT REFERENCES locations(id) ON DELETE SET NULL;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS impact_id BIGINT REFERENCES impact_levels(id) ON DELETE SET NULL;
UPDATE tickets t SET impact_id = (SELECT il.id FROM impact_levels il
                                   WHERE il.priority = t.priority
                                   ORDER BY il.sort_order LIMIT 1)
 WHERE t.impact_id IS NULL;
-- data de necessidade (informada pelo usuario) x previsao (definida pelo suporte) x SLA (due_at)
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS needed_by DATE;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS estimated_at TIMESTAMPTZ;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS assigned_moderator_id BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS simple_category_id BIGINT REFERENCES categories(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_tickets_location ON tickets(location_id);

-- Observadores do chamado
CREATE TABLE IF NOT EXISTS ticket_watchers (
    id         BIGSERIAL PRIMARY KEY,
    ticket_id  BIGINT      NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    user_id    BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    added_by   BIGINT      REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (ticket_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_watchers_user ON ticket_watchers(user_id);

-- Historico / auditoria completo (alem do historico de status)
CREATE TABLE IF NOT EXISTS ticket_history (
    id         BIGSERIAL PRIMARY KEY,
    ticket_id  BIGINT      NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    user_id    BIGINT      REFERENCES users(id) ON DELETE SET NULL,
    action     TEXT        NOT NULL,
    old_value  TEXT,
    new_value  TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ticket_history_ticket ON ticket_history(ticket_id, created_at);

-- Mensagens: 'internal' = nota interna da equipe (nao aparece para clientes)
ALTER TABLE ticket_messages DROP CONSTRAINT IF EXISTS ticket_messages_kind_check;
ALTER TABLE ticket_messages ADD CONSTRAINT ticket_messages_kind_check
    CHECK (kind IN ('comment', 'note', 'system', 'approval', 'internal'));

-- Garante uma categoria complexa pelo caminho (cria os niveis que faltarem)
CREATE OR REPLACE FUNCTION chama_ensure_category(path TEXT[]) RETURNS BIGINT AS $$
DECLARE
    parent BIGINT := NULL;
    cur    BIGINT;
    part   TEXT;
BEGIN
    FOREACH part IN ARRAY path LOOP
        cur := NULL;
        SELECT id INTO cur FROM categories
         WHERE lower(name) = lower(part) AND kind = 'complex'
           AND parent_id IS NOT DISTINCT FROM parent
         ORDER BY id LIMIT 1;
        IF cur IS NULL THEN
            INSERT INTO categories (name, parent_id, kind) VALUES (part, parent, 'complex')
            RETURNING id INTO cur;
        END IF;
        parent := cur;
    END LOOP;
    RETURN parent;
END;
$$ LANGUAGE plpgsql;

-- Categorias simples padrao (lista ORCIM / Beija-Flor) e para qual complexa
-- cada uma aponta. So cria quando ainda nao existe nenhuma categoria simples.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM categories WHERE kind = 'simple') THEN
    INSERT INTO categories (name, icon, description, examples, sort_order, kind, maps_to_id)
    SELECT v.name, v.icon, v.description, v.examples, v.ord, 'simple', chama_ensure_category(v.path)
    FROM (VALUES
      ('Computador com problema', '💻', 'O computador não liga, trava, está lento ou com erro.',
       'Não liga; tela azul; muito lento; travando', 1, ARRAY['Hardware', 'Computador']),
      ('Internet ou rede', '🌐', 'Sem internet, internet lenta ou problema de rede/Wi-Fi.',
       'Sem internet; Wi-Fi caiu; rede lenta', 2, ARRAY['Rede', 'Problemas de conexão']),
      ('Sistema ou programa', '🧾', 'Erro ou dúvida em algum sistema ou programa.',
       'PDV com erro; sistema não abre; programa travando', 3, ARRAY['Software', 'Sistemas Corporativos']),
      ('Impressora ou impressão', '🖨️', 'A impressora não imprime, atola papel ou está sem tinta/toner.',
       'Não imprime; papel atolado; sem toner', 4, ARRAY['Hardware', 'Impressora']),
      ('Acesso ou senha', '🔐', 'Senha bloqueada, esqueceu a senha ou precisa de acesso.',
       'Senha bloqueada; novo acesso; permissão', 5, ARRAY['Suporte', 'Acesso / Credenciais']),
      ('Nota fiscal / certificado', '📄', 'Problema para emitir nota fiscal ou com certificado digital.',
       'Nota não emite; certificado vencido', 6, ARRAY['Software', 'Nota fiscal / Certificado digital']),
      ('Equipamentos ou periféricos', '🔧', 'Mouse, teclado, monitor, leitor ou outro equipamento.',
       'Mouse quebrado; monitor sem imagem; leitor não lê', 7, ARRAY['Hardware', 'Monitor / Periférico']),
      ('Problemas elétricos (nobreak ou outros)', '⚡', 'Nobreak, tomada, energia ou outro problema elétrico.',
       'Nobreak apitando; sem energia; tomada queimada', 8, ARRAY['Infraestrutura', 'Energia / Nobreak'])
    ) AS v(name, icon, description, examples, ord, path);
    -- detalhamento usado pela equipe no modo complexo
    PERFORM chama_ensure_category(ARRAY['Rede', 'Problemas de conexão', 'DNS']);
    PERFORM chama_ensure_category(ARRAY['Rede', 'Problemas de conexão', 'Sem internet']);
    PERFORM chama_ensure_category(ARRAY['Rede', 'Problemas de conexão', 'Wi-Fi']);
  END IF;
END $$;

-- Caminho completo de uma categoria (ex.: "Rede > Problemas de conexão > DNS")
CREATE OR REPLACE FUNCTION chama_category_path(cid BIGINT) RETURNS TEXT AS $$
  WITH RECURSIVE up AS (
    SELECT id, parent_id, name, 0 AS depth FROM categories WHERE id = cid
    UNION ALL
    SELECT c.id, c.parent_id, c.name, up.depth + 1 FROM categories c JOIN up ON c.id = up.parent_id
  )
  SELECT string_agg(name, ' > ' ORDER BY depth DESC) FROM up;
$$ LANGUAGE sql STABLE;

-- Categoria simples que corresponde a uma complexa (procura nela e nas "maes")
CREATE OR REPLACE FUNCTION chama_simple_for(cid BIGINT) RETURNS BIGINT AS $$
  WITH RECURSIVE up AS (
    SELECT id, parent_id, 0 AS depth FROM categories WHERE id = cid
    UNION ALL
    SELECT c.id, c.parent_id, up.depth + 1 FROM categories c JOIN up ON c.id = up.parent_id
  )
  SELECT s.id FROM up
  JOIN categories s ON s.maps_to_id = up.id AND s.kind = 'simple' AND s.active
  ORDER BY up.depth, s.sort_order, s.id LIMIT 1;
$$ LANGUAGE sql STABLE;


-- =====================================================================
-- Encerramento do chamado: o que aconteceu, causa, acao no equipamento
-- e nota (0 a 5 estrelas) dada pela equipe ao usuario que abriu o chamado.
-- =====================================================================
CREATE TABLE IF NOT EXISTS resolution_causes (
    id          BIGSERIAL PRIMARY KEY,
    name        TEXT     NOT NULL UNIQUE,
    description TEXT,
    sort_order  INTEGER  NOT NULL DEFAULT 0,
    active      BOOLEAN  NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO resolution_causes (name, description, sort_order)
SELECT v.* FROM (VALUES
  ('Erro do usuário', 'Uso incorreto, configuração alterada ou passo esquecido pelo usuário.', 1),
  ('Acidente', 'Dano físico sem intenção: queda, líquido derramado, cabo puxado.', 2),
  ('Mau uso / negligência', 'Uso indevido ou descuido repetido com o equipamento.', 3),
  ('Falha do equipamento', 'Defeito, desgaste ou peça queimada (hardware).', 4),
  ('Falha de software / sistema', 'Erro de programa, atualização, vírus ou sistema fora do ar.', 5),
  ('Problema de rede / internet', 'Rede interna, Wi-Fi ou operadora de internet.', 6),
  ('Problema elétrico', 'Queda de energia, nobreak, tomada ou surto elétrico.', 7),
  ('Fornecedor externo', 'Causa em sistema, serviço ou equipamento de terceiros.', 8),
  ('Solicitação / serviço planejado', 'Não houve falha: instalação, configuração, troca preventiva ou pedido.', 9),
  ('Causa não identificada', 'Resolvido, mas não foi possível descobrir a causa.', 10)
) AS v(name, description, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM resolution_causes);

ALTER TABLE tickets ADD COLUMN IF NOT EXISTS resolution_notes TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS resolution_cause_id BIGINT REFERENCES resolution_causes(id) ON DELETE SET NULL;
-- equipment_action: repaired | adjusted | part_replaced | replaced | sent_external | no_change | discarded | no_equipment
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS equipment_action TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS requester_rating SMALLINT;
ALTER TABLE tickets DROP CONSTRAINT IF EXISTS tickets_requester_rating_check;
ALTER TABLE tickets ADD CONSTRAINT tickets_requester_rating_check CHECK (requester_rating BETWEEN 0 AND 5);
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS requester_rating_comment TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS resolved_by_id BIGINT REFERENCES users(id) ON DELETE SET NULL;

-- =====================================================================
-- Perfis e permissoes: o que cada perfil pode fazer (caixas de selecao no
-- menu do administrador). O Administrador Mestre sempre pode tudo.
-- Os valores padrao sao gravados pelo init.js (server/permissions.js).
-- =====================================================================
CREATE TABLE IF NOT EXISTS role_permissions (
    role_key   TEXT        NOT NULL,
    permission TEXT        NOT NULL,
    allowed    BOOLEAN     NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (role_key, permission)
);

-- Numero do chamado sem o prefixo "CH-" (ex.: CH-2026-00102 -> 2026-00102)
UPDATE tickets SET number = substr(number, 4) WHERE number LIKE 'CH-%';

-- =====================================================================
-- Contatos do WhatsApp (recepcao de chamados pelo WhatsApp).
-- Guarda o estado da identificacao de numeros que ainda nao sao usuarios.
--   status: new = primeira mensagem / awaiting_id = pediu identificacao
--           active = identificado (usuario criado) / blocked = desistiu
-- =====================================================================
CREATE TABLE IF NOT EXISTS whatsapp_contacts (
    phone           TEXT PRIMARY KEY,
    user_id         BIGINT REFERENCES users(id) ON DELETE SET NULL,
    status          TEXT NOT NULL DEFAULT 'new'
                    CHECK (status IN ('new','awaiting_id','active','blocked')),
    pending_message TEXT,
    pending_at      TIMESTAMPTZ,
    attempts        INTEGER NOT NULL DEFAULT 0,
    last_ticket_id  BIGINT REFERENCES tickets(id) ON DELETE SET NULL,
    last_seen_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_wa_contacts_user ON whatsapp_contacts(user_id);

-- Identificacao do chamado aberto pelo WhatsApp (para enviar a solucao de volta)
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS via_whatsapp BOOLEAN NOT NULL DEFAULT FALSE;

-- Bancos ja criados antes desta coluna
ALTER TABLE whatsapp_contacts ADD COLUMN IF NOT EXISTS last_ticket_id BIGINT REFERENCES tickets(id) ON DELETE SET NULL;

-- Coleta guiada: nome -> empresa -> descricao (o chamado so abre no final)
ALTER TABLE whatsapp_contacts ADD COLUMN IF NOT EXISTS step TEXT NOT NULL DEFAULT 'name';
ALTER TABLE whatsapp_contacts ADD COLUMN IF NOT EXISTS draft_name TEXT;
ALTER TABLE whatsapp_contacts ADD COLUMN IF NOT EXISTS draft_empresa TEXT;
-- step so faz sentido durante a coleta (NULL quando o contato ja esta ativo)
ALTER TABLE whatsapp_contacts ALTER COLUMN step DROP NOT NULL;

-- @@INVENTARIO@@  (o init.js cria as tabelas de inventario neste ponto)
-- Migracao: data programada da proxima manutencao do ativo
ALTER TABLE assets ADD COLUMN IF NOT EXISTS next_maintenance_date DATE;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS toner TEXT;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS cilindro TEXT;
-- campos do cadastro manual que a tela e a API já usam (faltavam no schema: o cadastro dava erro)
ALTER TABLE assets ADD COLUMN IF NOT EXISTS mac_address TEXT;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS memory_info TEXT;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS hd_info TEXT;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS cpu_info TEXT;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS os_info TEXT;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS license_info TEXT;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS ip_address TEXT;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS webcam BOOLEAN;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS eth_port BOOLEAN;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS maintenance_alert_notified_date DATE;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS next_maintenance_notes TEXT;

-- Historico de manutencoes realizadas no ativo
CREATE TABLE IF NOT EXISTS asset_maintenances (
    id          BIGSERIAL PRIMARY KEY,
    asset_id    BIGINT      NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    performed_at DATE       NOT NULL DEFAULT CURRENT_DATE,
    description TEXT        NOT NULL,
    created_by  BIGINT      NOT NULL REFERENCES users(id),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_asset_maintenances_asset ON asset_maintenances(asset_id, performed_at DESC);

-- ---------------------------------------------------------------------
-- Trigger: mantem updated_at atualizado
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_tickets_touch   ON tickets;
CREATE TRIGGER trg_tickets_touch
    BEFORE UPDATE ON tickets
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

DROP TRIGGER IF EXISTS trg_users_touch     ON users;
CREATE TRIGGER trg_users_touch
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

DROP TRIGGER IF EXISTS trg_entities_touch  ON entities;
CREATE TRIGGER trg_entities_touch
    BEFORE UPDATE ON entities
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

DROP TRIGGER IF EXISTS trg_locations_touch ON locations;
CREATE TRIGGER trg_locations_touch
    BEFORE UPDATE ON locations
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- ---------------------------------------------------------------------
-- Grupo Beija-Flor: empresa única e só categorias simples
-- ---------------------------------------------------------------------
INSERT INTO entities (name, category_mode) SELECT 'Grupo Beija-Flor', 'simple'
WHERE NOT EXISTS (SELECT 1 FROM entities);
UPDATE entities SET category_mode = 'simple' WHERE category_mode <> 'simple';

-- ---------------------------------------------------------------------
-- Pedido de material: lista de materiais (editada pelo administrador)
-- e os itens pedidos em cada chamado
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS materials (
    id          BIGSERIAL PRIMARY KEY,
    name        TEXT        NOT NULL,
    unit        TEXT,
    description TEXT,
    active      BOOLEAN     NOT NULL DEFAULT TRUE,
    sort_order  INTEGER     NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_materials_name ON materials (lower(name));

CREATE TABLE IF NOT EXISTS ticket_materials (
    id          BIGSERIAL PRIMARY KEY,
    ticket_id   BIGINT      NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    material_id BIGINT      REFERENCES materials(id) ON DELETE SET NULL,
    name        TEXT        NOT NULL,   -- nome guardado no pedido (não muda se o material for renomeado)
    unit        TEXT,
    quantity    INTEGER     NOT NULL CHECK (quantity > 0)
);
CREATE INDEX IF NOT EXISTS idx_ticket_materials_ticket ON ticket_materials(ticket_id);

-- categoria que abre a lista de materiais
ALTER TABLE categories ADD COLUMN IF NOT EXISTS is_material BOOLEAN NOT NULL DEFAULT FALSE;
INSERT INTO categories (name, kind, icon, description, examples, sort_order, is_material, active)
SELECT 'Pedido de material', 'simple', '📦', 'Peça algo que está faltando.', 'Toner; bobina; mouse; cabo', 0, TRUE, TRUE
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE is_material);

-- alguns materiais para começar (o administrador edita em Administração > Materiais)
INSERT INTO materials (name, unit, sort_order)
SELECT v.name, v.unit, v.ord FROM (VALUES
  ('Toner / cartucho de impressora', 'un', 1), ('Bobina de impressora (PDV)', 'un', 2), ('Papel A4', 'resma', 3),
  ('Mouse', 'un', 4), ('Teclado', 'un', 5), ('Cabo de rede', 'un', 6), ('Fone / headset', 'un', 7)
) AS v(name, unit, ord)
WHERE NOT EXISTS (SELECT 1 FROM materials);

-- Administrador Local virou Gestor (2026-11-19)
-- O Gestor (role_key 'manager') ganha o que o Administrador Local tinha liberado
-- (menos as notas internas, que sao da equipe de TI). Depois os usuarios
-- Administrador Local passam a ser Gestor. Roda uma vez: nas proximas, nao ha
-- mais linhas 'admin_local'.
INSERT INTO role_permissions (role_key, permission, allowed, updated_at)
SELECT 'manager', permission, TRUE, now() FROM role_permissions
WHERE role_key = 'admin_local' AND allowed AND permission <> 'ticket.internal'
ON CONFLICT (role_key, permission) DO UPDATE SET allowed = TRUE, updated_at = now();
DELETE FROM role_permissions WHERE role_key = 'admin_local';
UPDATE users SET role = 'client', client_level = 2 WHERE role = 'admin_local';

-- Dia a dia da TI saiu da Central (era outro sistema, 2026-11-19): some das permissoes.
-- As tabelas gbf_* nao sao apagadas aqui (os dados ficam guardados no banco).
DELETE FROM role_permissions WHERE permission IN ('ti.view', 'ti.manage');

-- =====================================================================
-- Perfis de opções (2026-11-19)
-- O que já existe (profile_id NULL) é o perfil "Padrão", que não pode ser alterado.
-- Cada perfil novo começa como cópia do Padrão (categorias, urgências e causas) e
-- pode ser editado. Cada empresa escolhe o perfil que usa (option_profile_id NULL = Padrão).
-- Apagar um perfil marca deleted_at e devolve as empresas ao Padrão; as opções dele ficam
-- guardadas porque os chamados antigos continuam apontando para elas.
-- =====================================================================
CREATE TABLE IF NOT EXISTS option_profiles (
    id          BIGSERIAL PRIMARY KEY,
    name        TEXT        NOT NULL,
    description TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at  TIMESTAMPTZ
);
ALTER TABLE categories        ADD COLUMN IF NOT EXISTS profile_id BIGINT REFERENCES option_profiles(id);
ALTER TABLE impact_levels     ADD COLUMN IF NOT EXISTS profile_id BIGINT REFERENCES option_profiles(id);
ALTER TABLE resolution_causes ADD COLUMN IF NOT EXISTS profile_id BIGINT REFERENCES option_profiles(id);
ALTER TABLE entities          ADD COLUMN IF NOT EXISTS option_profile_id BIGINT REFERENCES option_profiles(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_categories_profile ON categories(profile_id);
CREATE INDEX IF NOT EXISTS idx_impact_levels_profile ON impact_levels(profile_id);
CREATE INDEX IF NOT EXISTS idx_resolution_causes_profile ON resolution_causes(profile_id);
-- o nome passa a ser único dentro de cada perfil (antes era único no sistema todo)
ALTER TABLE impact_levels DROP CONSTRAINT IF EXISTS impact_levels_name_key;
ALTER TABLE resolution_causes DROP CONSTRAINT IF EXISTS resolution_causes_name_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_impact_levels_perfil_nome ON impact_levels (COALESCE(profile_id, 0), name);
CREATE UNIQUE INDEX IF NOT EXISTS uq_resolution_causes_perfil_nome ON resolution_causes (COALESCE(profile_id, 0), name);
-- empresa apontando para perfil apagado volta ao Padrão
UPDATE entities e SET option_profile_id = NULL
 WHERE option_profile_id IS NOT NULL
   AND EXISTS (SELECT 1 FROM option_profiles p WHERE p.id = e.option_profile_id AND p.deleted_at IS NOT NULL);

-- =====================================================================
-- Causa neutra no encerramento: chamado aberto por engano, duplicado ou
-- que já se resolveu sozinho. Com ela só a causa é obrigatória.
-- Existe no Padrão e em cada perfil de opções.
-- =====================================================================
ALTER TABLE resolution_causes ADD COLUMN IF NOT EXISTS neutral BOOLEAN NOT NULL DEFAULT FALSE;
INSERT INTO resolution_causes (name, description, sort_order, active, neutral, profile_id)
SELECT 'Sem problema / aberto por engano',
       'Não havia nada para consertar: chamado aberto por engano, duplicado ou o problema já tinha sumido.',
       0, TRUE, TRUE, p.id
  FROM (SELECT NULL::bigint AS id UNION ALL SELECT id FROM option_profiles WHERE deleted_at IS NULL) p
 WHERE NOT EXISTS (SELECT 1 FROM resolution_causes rc
                    WHERE rc.neutral AND COALESCE(rc.profile_id, 0) = COALESCE(p.id, 0))
   AND NOT EXISTS (SELECT 1 FROM resolution_causes rc
                    WHERE rc.name = 'Sem problema / aberto por engano' AND COALESCE(rc.profile_id, 0) = COALESCE(p.id, 0));
UPDATE resolution_causes SET neutral = TRUE
 WHERE name = 'Sem problema / aberto por engano' AND NOT neutral;

-- Localização: latitude e longitude (para mapa e rotas)
ALTER TABLE locations ADD COLUMN IF NOT EXISTS latitude NUMERIC(9,6);
ALTER TABLE locations ADD COLUMN IF NOT EXISTS longitude NUMERIC(9,6);

-- Em atendimento (2026-11-23): o chamado que cada técnico está atendendo agora
ALTER TABLE users ADD COLUMN IF NOT EXISTS working_ticket_id BIGINT REFERENCES tickets(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS working_since TIMESTAMPTZ;
-- resolveu, fechou, cancelou ou trocou o técnico: quem estava atendendo deixa de estar
CREATE OR REPLACE FUNCTION chama_limpa_atendimento() RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status IN (5, 6, 7) THEN
    UPDATE users SET working_ticket_id = NULL, working_since = NULL WHERE working_ticket_id = NEW.id;
  ELSIF NEW.assigned_user_id IS DISTINCT FROM OLD.assigned_user_id THEN
    UPDATE users SET working_ticket_id = NULL, working_since = NULL
     WHERE working_ticket_id = NEW.id AND id IS DISTINCT FROM NEW.assigned_user_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_chama_limpa_atendimento ON tickets;
CREATE TRIGGER trg_chama_limpa_atendimento AFTER UPDATE OF status, assigned_user_id ON tickets
  FOR EACH ROW EXECUTE FUNCTION chama_limpa_atendimento();

-- Observadores tirados do sistema (2026-11-23): some a permissão. A tabela ticket_watchers
-- fica guardada (histórico), mas não dá mais acesso nem avisos.
DELETE FROM role_permissions WHERE permission = 'ticket.watchers';

-- =====================================================================
-- Chat interno (2026-11-24): conversas diretas e grupos, com @ e #
-- =====================================================================
CREATE TABLE IF NOT EXISTS chat_conversations (
    id              BIGSERIAL PRIMARY KEY,
    kind            TEXT NOT NULL CHECK (kind IN ('direct','group')),
    name            TEXT,
    direct_key      TEXT UNIQUE,           -- "12:34" (as duas pessoas da conversa direta)
    created_by      BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_message_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS chat_members (
    conversation_id BIGINT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
    user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_read_at    TIMESTAMPTZ,
    joined_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_chat_members_user ON chat_members(user_id);
CREATE TABLE IF NOT EXISTS chat_messages (
    id              BIGSERIAL PRIMARY KEY,
    conversation_id BIGINT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
    user_id         BIGINT REFERENCES users(id) ON DELETE SET NULL,
    content         TEXT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at      TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_conv ON chat_messages(conversation_id, id DESC);
-- aviso que abre outra tela (ex.: citação no chat abre a conversa)
ALTER TABLE inapp_notifications ADD COLUMN IF NOT EXISTS link TEXT;

-- =====================================================================
-- Inventário e Estoque de T.I. (2026-11-24)
--   local do posto, preço, AnyDesk e acesso mestre da Orcim (senhas criptografadas),
--   estados novos com cores, razões de retirada (por perfil de opções) e movimentações.
-- =====================================================================
ALTER TABLE assets ADD COLUMN IF NOT EXISTS location_id BIGINT REFERENCES locations(id) ON DELETE SET NULL;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS price NUMERIC(12,2);
ALTER TABLE assets ADD COLUMN IF NOT EXISTS anydesk_id TEXT;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS anydesk_password_enc TEXT;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS master_user_enc TEXT;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS master_password_enc TEXT;
CREATE INDEX IF NOT EXISTS idx_assets_location ON assets(location_id);
-- estados: Operando, Em conserto, Estragado, Comprado (aguardando chegar), Pronto para entregar, Em estoque
-- (+ Descartado e Extraviado, que já existiam)
ALTER TABLE assets DROP CONSTRAINT IF EXISTS assets_status_check;
UPDATE assets SET status = 'OPERATING' WHERE status = 'ACTIVE';
UPDATE assets SET status = 'REPAIR'    WHERE status = 'MAINTENANCE';
UPDATE assets SET status = 'BROKEN'    WHERE status = 'INACTIVE';
ALTER TABLE assets ADD CONSTRAINT assets_status_check
  CHECK (status IN ('OPERATING','REPAIR','BROKEN','ORDERED','READY','STOCK','DISPOSED','LOST'));
ALTER TABLE assets ALTER COLUMN status SET DEFAULT 'OPERATING';
-- categoria nova: periférico / acessório (mouse, teclado, cabo, headset...)
-- (03/12/2026) as categorias passaram para a tabela inv_categorias (dá para criar, renomear e excluir): sem lista fixa aqui
ALTER TABLE assets DROP CONSTRAINT IF EXISTS assets_type_check;

-- Razões de retirada do estoque (Categorias e opções > Razões de retirada)
CREATE TABLE IF NOT EXISTS stock_reasons (
    id          BIGSERIAL PRIMARY KEY,
    name        TEXT NOT NULL,
    description TEXT,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    active      BOOLEAN NOT NULL DEFAULT TRUE,
    profile_id  BIGINT REFERENCES option_profiles(id),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_stock_reasons_perfil_nome ON stock_reasons (COALESCE(profile_id, 0), name);
-- razões padrão (no Padrão e em cada perfil de opções que ainda não tem nenhuma)
INSERT INTO stock_reasons (name, description, sort_order, profile_id)
SELECT v.name, v.description, v.ord, p.id
  FROM (VALUES
    ('O outro item estragou', 'O equipamento que estava em uso quebrou e não tem conserto rápido.', 1),
    ('O outro item está em conserto', 'Substituição temporária enquanto o equipamento é consertado.', 2),
    ('Funcionário novo ou posto novo', 'Primeiro equipamento de uma pessoa, caixa, setor ou unidade nova.', 3),
    ('Troca por um melhor (upgrade)', 'O equipamento atual funciona, mas não dá conta do serviço.', 4),
    ('Perda, furto ou roubo', 'O equipamento anterior sumiu.', 5),
    ('Acidente (queda, líquido, raio)', 'O equipamento anterior foi danificado por acidente.', 6),
    ('Uso temporário ou evento', 'Empréstimo por um período; deve voltar ao estoque.', 7),
    ('Reposição de consumível', 'Toner, cabo, mouse, teclado e outros itens que gastam.', 8),
    ('Outro', 'Explique na observação.', 99)
  ) AS v(name, description, ord)
  CROSS JOIN (SELECT NULL::bigint AS id UNION ALL SELECT id FROM option_profiles WHERE deleted_at IS NULL) p
 WHERE NOT EXISTS (SELECT 1 FROM stock_reasons r WHERE COALESCE(r.profile_id, 0) = COALESCE(p.id, 0));

-- Movimentações do estoque (baixa, devolução, transferência, entrada): base do log e do relatório
CREATE TABLE IF NOT EXISTS stock_movements (
    id               BIGSERIAL PRIMARY KEY,
    asset_id         BIGINT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    kind             TEXT NOT NULL CHECK (kind IN ('entry','withdraw','return','transfer')),
    user_id          BIGINT REFERENCES users(id) ON DELETE SET NULL,
    reason_id        BIGINT REFERENCES stock_reasons(id) ON DELETE SET NULL,
    reason_name      TEXT,
    from_entity_id   BIGINT REFERENCES entities(id) ON DELETE SET NULL,
    to_entity_id     BIGINT REFERENCES entities(id) ON DELETE SET NULL,
    from_location_id BIGINT REFERENCES locations(id) ON DELETE SET NULL,
    to_location_id   BIGINT REFERENCES locations(id) ON DELETE SET NULL,
    price            NUMERIC(12,2),
    note             TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_stock_mov_asset ON stock_movements(asset_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_mov_data ON stock_movements(created_at DESC);

-- =====================================================================
-- Encerramento (2026-11-24)
--   - nota do usuário em checklist (5 itens, cada "sim" = 1 estrela)
--   - "Em pausa" com motivo e data para retomar (volta sozinho)
--   - técnico fecha direto; o usuário pode reabrir em até 3 dias
--   - o usuário fecha o próprio chamado com motivo, ou marca "resolvido"
--     e o técnico avalia depois (causa + checklist) para fechar
-- =====================================================================
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS requester_rating_criteria JSONB;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS pause_reason TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS pause_until DATE;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS pause_prev_status SMALLINT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS paused_at TIMESTAMPTZ;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS paused_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS reopen_until TIMESTAMPTZ;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS awaiting_evaluation BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS closed_by_requester BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS requester_close_reason TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS requester_close_note TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS requester_close_ref BIGINT REFERENCES tickets(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_tickets_pausa ON tickets(pause_until) WHERE status = 4;
-- mudanças feitas pelo próprio sistema (ex.: fim da pausa) não têm usuário
ALTER TABLE ticket_status_history ALTER COLUMN user_id DROP NOT NULL;
-- pausou, resolveu, fechou ou cancelou: quem estava atendendo deixa de estar
CREATE OR REPLACE FUNCTION chama_limpa_atendimento() RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status IN (4, 5, 6, 7) THEN
    UPDATE users SET working_ticket_id = NULL, working_since = NULL WHERE working_ticket_id = NEW.id;
  ELSIF NEW.assigned_user_id IS DISTINCT FROM OLD.assigned_user_id THEN
    UPDATE users SET working_ticket_id = NULL, working_since = NULL
     WHERE working_ticket_id = NEW.id AND id IS DISTINCT FROM NEW.assigned_user_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Ajustes que rodam uma vez só (não desfazem o que o admin mudar depois)
CREATE TABLE IF NOT EXISTS schema_marcos (
    nome     TEXT PRIMARY KEY,
    feito_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- o usuário comum (perfil Usuário) não vê o estoque (02/12/2026): sai "Ver o estoque e dar baixa nos itens"
DO $marco$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'usuario_sem_estoque') THEN
    UPDATE role_permissions SET allowed = FALSE, updated_at = now() WHERE role_key = 'user' AND permission = 'stock.withdraw';
    INSERT INTO schema_marcos (nome) VALUES ('usuario_sem_estoque');
  END IF;
END $marco$;
-- o Gestor não cadastra usuário, material nem local (02/12/2026): os cadastros são da ORCIM
DO $marco$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'gestor_sem_cadastros') THEN
    UPDATE role_permissions SET allowed = FALSE, updated_at = now()
      WHERE role_key = 'manager' AND permission IN ('users.manage', 'locations.manage', 'materials.manage');
    INSERT INTO schema_marcos (nome) VALUES ('gestor_sem_cadastros');
  END IF;
END $marco$;
-- o técnico passa a poder fechar o chamado direto (o usuário ainda pode reabrir em até 3 dias)
DO $marco$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'tecnico_fecha_direto') THEN
    UPDATE role_permissions SET allowed = TRUE WHERE role_key = 'technician' AND permission = 'ticket.resolve_direct';
    INSERT INTO schema_marcos (nome) VALUES ('tecnico_fecha_direto');
  END IF;
END $marco$;

-- =====================================================================
-- Localizações: CEP em campo próprio (2026-11-25). O campo "Código" sai da tela.
-- O CEP que estava escrito dentro do endereço ("... · CEP 30516-120") vai para o campo CEP.
-- =====================================================================
ALTER TABLE locations ADD COLUMN IF NOT EXISTS cep TEXT;
UPDATE locations
   SET cep = regexp_replace(substring(address from '(?i)CEP[:\s]*(\d{5}-?\d{3})'), '^(\d{5})-?(\d{3})$', '\1-\2'),
       address = NULLIF(btrim(regexp_replace(address, '\s*[·,|]?\s*CEP[:\s]*\d{5}-?\d{3}', '', 'i'), ' ·,|–-'), '')
 WHERE cep IS NULL AND address ~* 'CEP[:\s]*\d{5}-?\d{3}';

-- =====================================================================
-- Manutenção pede o equipamento (2026-11-26)
--   categoria com requires_asset: quem abre escolhe o item do inventário, ou
--   "Não se aplica" (sem etiqueta, ex.: mouse) ou "Não encontrei a etiqueta" (a TI marca depois)
-- =====================================================================
ALTER TABLE categories ADD COLUMN IF NOT EXISTS requires_asset BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS asset_pendente BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS asset_nao_aplica BOOLEAN NOT NULL DEFAULT FALSE;
-- uma vez só: as categorias que já são de equipamento passam a pedir o item (o admin muda depois em Categorias e opções)
DO $marco$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'categorias_pedem_equipamento') THEN
    UPDATE categories SET requires_asset = TRUE
     WHERE kind = 'simple' AND NOT is_material
       AND name ~* '(computador|impressora|monitor|notebook|equipamento|nobreak|celular|tablet|pdv|leitor|balan)';
    INSERT INTO schema_marcos (nome) VALUES ('categorias_pedem_equipamento');
  END IF;
END $marco$;

-- =====================================================================
-- Pedidos de material: situação de cada item (2026-11-26)
--   solicitado (pedido) -> comprado -> chegou -> entregue (ou cancelado)
--   destino: para onde foi quando entregue (estoque de T.I. ou inventário) e o equipamento criado
-- =====================================================================
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'solicitado';
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS status_at TIMESTAMPTZ;
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS status_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS destino TEXT;
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS asset_id BIGINT REFERENCES assets(id) ON DELETE SET NULL;
ALTER TABLE ticket_materials DROP CONSTRAINT IF EXISTS ticket_materials_status_check;
-- (aceita também as etapas que vieram depois; a regra final fica mais abaixo, em "Etapas do pedido de material")
ALTER TABLE ticket_materials ADD CONSTRAINT ticket_materials_status_check
  CHECK (status IN ('solicitado','comprado','transito','chegou','rota','entregue','cancelado'));
ALTER TABLE ticket_materials DROP CONSTRAINT IF EXISTS ticket_materials_destino_check;
ALTER TABLE ticket_materials ADD CONSTRAINT ticket_materials_destino_check
  CHECK (destino IS NULL OR destino IN ('estoque','inventario','nenhum'));

-- =====================================================================
-- Agenda de rotas (2026-11-26): dia, técnico e os locais na ordem de visita
-- =====================================================================
CREATE TABLE IF NOT EXISTS route_plans (
    id            BIGSERIAL PRIMARY KEY,
    data          DATE NOT NULL,
    technician_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    nota          TEXT,
    created_by    BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_route_plans_data ON route_plans(data);
CREATE TABLE IF NOT EXISTS route_plan_stops (
    id          BIGSERIAL PRIMARY KEY,
    plan_id     BIGINT NOT NULL REFERENCES route_plans(id) ON DELETE CASCADE,
    location_id BIGINT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    ordem       INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_route_plan_stops_plan ON route_plan_stops(plan_id);
CREATE INDEX IF NOT EXISTS idx_route_plan_stops_loc ON route_plan_stops(location_id);
-- situação da rota (2026-11-27): agendada -> em andamento (Começar rota) -> concluída (Concluir rota)
ALTER TABLE route_plans ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'agendada';
ALTER TABLE route_plans DROP CONSTRAINT IF EXISTS route_plans_status_check;
-- (30/11/2026) nao_concluida: o dia passou sem concluir; o sistema fecha a rota e registra. Dá para reagendar.
ALTER TABLE route_plans ADD CONSTRAINT route_plans_status_check CHECK (status IN ('agendada','em_andamento','concluida','nao_concluida'));
ALTER TABLE route_plans ADD COLUMN IF NOT EXISTS fechada_em TIMESTAMPTZ;
-- histórico da rota (fechada pelo sistema, reagendada, concluída depois)
CREATE TABLE IF NOT EXISTS route_plan_eventos (
    id         BIGSERIAL PRIMARY KEY,
    plan_id    BIGINT NOT NULL REFERENCES route_plans(id) ON DELETE CASCADE,
    user_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,
    acao       TEXT NOT NULL,
    detalhe    TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_route_plan_eventos_plan ON route_plan_eventos(plan_id);
ALTER TABLE route_plans ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ;
ALTER TABLE route_plans ADD COLUMN IF NOT EXISTS started_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE route_plans ADD COLUMN IF NOT EXISTS concluded_at TIMESTAMPTZ;
ALTER TABLE route_plans ADD COLUMN IF NOT EXISTS concluded_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
-- O que levar: os itens de pedido das paradas entram marcados; aqui ficam os que a pessoa desmarcou
-- =====================================================================
-- Itens em manutenção (2026-11-27): pedido de manutenção de um item do inventário, com etapas
--   pedida -> retirada -> em_conserto -> pronta -> rota -> devolvida | sem_conserto | cancelada
--   estado_antes: estado do item quando a manutenção foi pedida (volta para ele na devolução)
-- =====================================================================
CREATE TABLE IF NOT EXISTS manutencoes (
    id           BIGSERIAL PRIMARY KEY,
    asset_id     BIGINT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    ticket_id    BIGINT REFERENCES tickets(id) ON DELETE SET NULL,
    entity_id    BIGINT REFERENCES entities(id) ON DELETE SET NULL,
    location_id  BIGINT REFERENCES locations(id) ON DELETE SET NULL,
    problema     TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'pedida',
    estado_antes TEXT,
    etapas       JSONB NOT NULL DEFAULT '{}'::jsonb,
    previsao     DATE,
    solucao      TEXT,
    pedido_por   BIGINT REFERENCES users(id) ON DELETE SET NULL,
    status_by    BIGINT REFERENCES users(id) ON DELETE SET NULL,
    status_at    TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE manutencoes DROP CONSTRAINT IF EXISTS manutencoes_status_check;
ALTER TABLE manutencoes ADD CONSTRAINT manutencoes_status_check
  CHECK (status IN ('pedida','retirada','em_conserto','pronta','rota','devolvida','sem_conserto','cancelada'));
CREATE INDEX IF NOT EXISTS idx_manutencoes_asset ON manutencoes(asset_id);
CREATE INDEX IF NOT EXISTS idx_manutencoes_ticket ON manutencoes(ticket_id);
CREATE INDEX IF NOT EXISTS idx_manutencoes_abertas ON manutencoes(location_id) WHERE status NOT IN ('devolvida','sem_conserto','cancelada');
-- rota: manutenções que a pessoa desmarcou (buscar ou devolver)
ALTER TABLE route_plans ADD COLUMN IF NOT EXISTS manut_fora BIGINT[] NOT NULL DEFAULT '{}';

-- o perfil Usuário passa a ver o inventário (só do local do seu cadastro), uma vez só
DO $marco$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'usuario_ve_inventario_do_local') THEN
    INSERT INTO role_permissions (role_key, permission, allowed, updated_at) VALUES ('user', 'inventory.view', TRUE, now())
      ON CONFLICT (role_key, permission) DO UPDATE SET allowed = TRUE, updated_at = now();
    INSERT INTO schema_marcos (nome) VALUES ('usuario_ve_inventario_do_local');
  END IF;
END $marco$;
ALTER TABLE route_plans ADD COLUMN IF NOT EXISTS itens_fora BIGINT[] NOT NULL DEFAULT '{}';
-- (03/12/2026) quais chamados a pessoa vai atender na rota: todos os chamados abertos das paradas entram marcados;
--   aqui ficam os que ela desmarcou (os itens de pedido deles também não vão nesta rota)
ALTER TABLE route_plans ADD COLUMN IF NOT EXISTS chamados_fora BIGINT[] NOT NULL DEFAULT '{}';

-- Pedido ligado ao inventário: preço unitário, posto de destino, categoria e os equipamentos criados (2026-11-26)
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS price NUMERIC(12,2);
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS location_id BIGINT REFERENCES locations(id) ON DELETE SET NULL;
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS asset_type TEXT;
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS asset_ids BIGINT[] NOT NULL DEFAULT '{}';
UPDATE ticket_materials SET asset_ids = ARRAY[asset_id] WHERE asset_id IS NOT NULL AND asset_ids = '{}';

-- =====================================================================
-- Itens de quantidade e item substituído na retirada (2026-11-26)
--   controle 'unidade'   : um registro por equipamento, com etiqueta (monitor, PC, impressora)
--   controle 'quantidade': um registro por posto com a quantidade (mouse, teclado, cabo: sem etiqueta)
--   motivo da retirada com efeito: o item substituído muda de estado sozinho
--     (estragou -> Estragado, em conserto -> Em conserto, furto -> Extraviado, upgrade -> volta ao estoque)
-- =====================================================================
ALTER TABLE assets ADD COLUMN IF NOT EXISTS controle TEXT NOT NULL DEFAULT 'unidade';
ALTER TABLE assets ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 1;
-- dono do item que fica com uma pessoa (e não num local): usuário cadastrado (responsible_user_id) ou só o nome
ALTER TABLE assets ADD COLUMN IF NOT EXISTS dono_nome TEXT;
ALTER TABLE assets DROP CONSTRAINT IF EXISTS assets_controle_check;
ALTER TABLE assets ADD CONSTRAINT assets_controle_check CHECK (controle IN ('unidade','quantidade'));
ALTER TABLE assets DROP CONSTRAINT IF EXISTS assets_quantity_check;
ALTER TABLE assets ADD CONSTRAINT assets_quantity_check CHECK (quantity >= 0);
ALTER TABLE stock_reasons ADD COLUMN IF NOT EXISTS efeito TEXT;
ALTER TABLE stock_reasons DROP CONSTRAINT IF EXISTS stock_reasons_efeito_check;
ALTER TABLE stock_reasons ADD CONSTRAINT stock_reasons_efeito_check CHECK (efeito IS NULL OR efeito IN ('BROKEN','REPAIR','LOST','STOCK'));
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 1;
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS replaced_asset_id BIGINT REFERENCES assets(id) ON DELETE SET NULL;
-- uma vez só: os motivos padrão que trocam um item ganham o efeito (o admin muda depois em Categorias e opções)
DO $marco$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'motivos_com_efeito') THEN
    UPDATE stock_reasons SET efeito = 'BROKEN' WHERE efeito IS NULL AND (name ILIKE 'O outro item estragou%' OR name ILIKE 'Acidente%');
    UPDATE stock_reasons SET efeito = 'REPAIR' WHERE efeito IS NULL AND name ILIKE 'O outro item está em conserto%';
    UPDATE stock_reasons SET efeito = 'LOST'   WHERE efeito IS NULL AND name ILIKE 'Perda, furto%';
    UPDATE stock_reasons SET efeito = 'STOCK'  WHERE efeito IS NULL AND name ILIKE 'Troca por um melhor%';
    -- periféricos já cadastrados passam a ser contados por quantidade
    UPDATE assets SET controle = 'quantidade' WHERE type = 'PERIPHERAL' AND (asset_tag IS NULL OR asset_tag = '');
    INSERT INTO schema_marcos (nome) VALUES ('motivos_com_efeito');
  END IF;
END $marco$;

-- =====================================================================
-- Estoque da ORCIM (2026-11-26)
--   Item da ORCIM = equipamento ainda sem empresa (entity_id NULL). Ele não aparece em nada das
--   empresas (inventário, estoque de T.I., relatórios) até ser transferido para uma empresa e posto.
--   A movimentação "transfer" com from_entity_id NULL é a saída do Estoque da ORCIM.
-- =====================================================================
ALTER TABLE assets ALTER COLUMN entity_id DROP NOT NULL;
CREATE INDEX IF NOT EXISTS idx_assets_orcim ON assets(id) WHERE entity_id IS NULL;

-- =====================================================================
-- Etapas do pedido de material (2026-11-26)
--   (Comprado = a caminho da ORCIM: o que estava em 'transito' vira 'comprado')
--   Pedido -> Comprado -> A caminho da ORCIM -> Na ORCIM -> A caminho do local -> Entregue
--   etapas: quando cada etapa aconteceu ({"comprado": "2026-11-26T10:00:00Z", ...})
--   previsao: dia previsto para a entrega no local (da rota agendada ou informado pela TI)
--   origem_orcim: o item vai sair do Estoque da ORCIM ao confirmar a entrega
--   A entrega é confirmada por quem pediu ("Recebi") ou pelo técnico.
-- =====================================================================
ALTER TABLE ticket_materials DROP CONSTRAINT IF EXISTS ticket_materials_status_check;
DO $junta$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ticket_materials' AND column_name = 'etapas') THEN
    UPDATE ticket_materials SET etapas = (etapas - 'transito') || CASE WHEN etapas ? 'comprado' OR NOT etapas ? 'transito' THEN '{}'::jsonb
                                            ELSE jsonb_build_object('comprado', etapas->'transito') END
      WHERE etapas ? 'transito';
  END IF;
  UPDATE ticket_materials SET status = 'comprado' WHERE status = 'transito';
END $junta$;
ALTER TABLE ticket_materials ADD CONSTRAINT ticket_materials_status_check
  CHECK (status IN ('solicitado','comprado','chegou','rota','entregue','cancelado'));
-- "Comprado" e "A caminho da ORCIM" são a mesma etapa (o que estava em trânsito volta para comprado)
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS etapas JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS previsao DATE;
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS origem_orcim BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS confirmado_por BIGINT REFERENCES users(id) ON DELETE SET NULL;
-- o item do pedido saiu do Estoque de T.I. do próprio local (a ORCIM viu que já tinha lá)
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS origem_local BOOLEAN NOT NULL DEFAULT FALSE;
-- achar o pedido de um item do inventário (selo da etapa ao lado do nome do item)
CREATE INDEX IF NOT EXISTS idx_ticket_materials_asset_ids ON ticket_materials USING gin (asset_ids);
CREATE INDEX IF NOT EXISTS idx_ticket_materials_asset_id ON ticket_materials (asset_id);
DO $marco$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'pedido_etapas') THEN
    UPDATE ticket_materials SET etapas = jsonb_build_object(status, COALESCE(status_at, now()))
      WHERE etapas = '{}'::jsonb AND status <> 'solicitado';
    INSERT INTO schema_marcos (nome) VALUES ('pedido_etapas');
  END IF;
END $marco$;
-- =====================================================================
-- Materiais em 3 tipos e chamado "Solicitar manutenção" (2026-11-30)
--   consumível (papel, toner, bobina...), periférico (mouse, teclado, cabo...) e equipamento
--   (com etiqueta, mais caro e importante: notebook, computador, monitor...). A requisição pode misturar os tipos.
--   "Solicitar manutenção": a pessoa escolhe um equipamento com etiqueta e o chamado já abre a manutenção dele.
-- =====================================================================
ALTER TABLE materials ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'periferico';
ALTER TABLE materials DROP CONSTRAINT IF EXISTS materials_tipo_check;
ALTER TABLE materials ADD CONSTRAINT materials_tipo_check CHECK (tipo IN ('consumivel','periferico','equipamento'));
-- categoria do item no inventário quando o equipamento chega (Notebook, Monitor...)
ALTER TABLE materials ADD COLUMN IF NOT EXISTS asset_type TEXT;
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS tipo TEXT;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS is_manutencao BOOLEAN NOT NULL DEFAULT FALSE;
-- telefone de contato de quem fica com o item (sugerido ao transferir entre pessoas)
ALTER TABLE assets ADD COLUMN IF NOT EXISTS dono_telefone TEXT;
-- foto do material (ajuda a identificar o item no catálogo da requisição); sem foto, vale o ícone padrão
ALTER TABLE materials ADD COLUMN IF NOT EXISTS foto_path TEXT;
ALTER TABLE materials ADD COLUMN IF NOT EXISTS foto_mime TEXT;
ALTER TABLE materials ADD COLUMN IF NOT EXISTS foto_em TIMESTAMPTZ;
-- (03/12/2026) ícone escolhido no cadastro (lista de ícones); vazio = automático pelo nome
ALTER TABLE materials ADD COLUMN IF NOT EXISTS icone TEXT;
-- item que a pessoa não achou na lista e sugeriu: a ORCIM cadastra o material e ele fica ligado ao pedido
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS sugestao BOOLEAN NOT NULL DEFAULT FALSE;
DO $marco$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'materiais_tres_tipos') THEN
    UPDATE materials SET tipo = 'consumivel'
     WHERE name ~* '(toner|cartucho|tinta|cilindro|drum|papel|bobina|etiqueta|pilha|bateria|fita|refil)';
    UPDATE materials SET tipo = 'equipamento'
     WHERE tipo = 'periferico' AND name ~* '(notebook|computador|desktop|monitor|impressora|nobreak|celular|tablet)';
    -- alguns equipamentos para começar (o administrador muda em Cadastros > Materiais > Equipamentos)
    INSERT INTO materials (name, unit, sort_order, tipo, asset_type)
    SELECT v.name, 'un', v.ord, 'equipamento', v.tp FROM (VALUES
      ('Notebook', 20, 'NOTEBOOK'), ('Computador (desktop)', 21, 'COMPUTER'), ('Monitor', 22, 'MONITOR'),
      ('Impressora', 23, 'PRINTER'), ('Nobreak', 24, 'UPS'), ('Celular', 25, 'MOBILE_DEVICE')) AS v(name, ord, tp)
    WHERE NOT EXISTS (SELECT 1 FROM materials m WHERE lower(m.name) = lower(v.name));
    UPDATE ticket_materials tm SET tipo = m.tipo FROM materials m WHERE m.id = tm.material_id AND tm.tipo IS NULL;
    INSERT INTO categories (name, kind, icon, description, examples, sort_order, is_manutencao, active)
    SELECT 'Solicitar manutenção', 'simple', '🛠️',
           'Um equipamento com etiqueta precisa de conserto ou revisão: a TI busca, conserta e devolve.',
           'Notebook com a tela quebrada; impressora para revisão; nobreak sem bateria', 1, TRUE, TRUE
    WHERE NOT EXISTS (SELECT 1 FROM categories WHERE is_manutencao);
    UPDATE categories SET name = 'Requisição de materiais',
           description = 'Peça consumíveis (papel, toner), periféricos (mouse, teclado) ou equipamentos (notebook, monitor). Dá para misturar no mesmo pedido.',
           examples = 'Toner; papel A4; mouse; notebook'
     WHERE is_material AND name = 'Pedido de material';
    INSERT INTO schema_marcos (nome) VALUES ('materiais_tres_tipos');
  END IF;
END $marco$;

-- Consumíveis sugeridos (30/11/2026): o que a TI mais repõe nos postos, na conveniência e nos restaurantes.
--   Só entra o que ainda não existe com nome parecido (o administrador muda em Cadastros > Materiais > Consumíveis).
DO $marco$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'consumiveis_sugeridos') THEN
    INSERT INTO materials (name, unit, description, sort_order, tipo)
    SELECT v.name, v.unit, v.descr, v.ord, 'consumivel' FROM (VALUES
      ('Bobina da maquininha de cartão (57 mm)', 'un', 'Rolo de 57 mm da maquininha de cartão (POS/TEF). Não é a do PDV, que é de 80 mm.', 30, 'maquininha|57 ?mm'),
      ('Etiquetas adesivas (impressora de etiquetas)', 'rolo', 'Rolo de etiquetas para a impressora de etiquetas, como as de preço da conveniência.', 31, 'etiquetas? adesiv'),
      ('Ribbon (impressora de etiquetas)', 'un', 'Fita que imprime nas etiquetas. Informe o modelo da impressora.', 32, 'ribbon'),
      ('Bobina de etiqueta da balança', 'rolo', 'Etiquetas da balança (restaurante por quilo, açougue).', 33, 'balan[cç]a'),
      ('Etiqueta patrimonial da ORCIM', 'un', 'Etiqueta com código para identificar equipamentos novos.', 34, 'patrimon'),
      ('Pilhas AA / AAA', 'par', 'Para mouse e teclado sem fio e controles remotos. Diga na observação se é AA ou AAA.', 35, 'pilha'),
      ('Bateria CR2032 (placa-mãe)', 'un', 'Bateria do relógio do computador: troque quando a data e a hora voltam sozinhas.', 36, 'cr ?2032'),
      ('Bateria de nobreak (12V 7Ah)', 'un', 'Bateria interna do nobreak que não segura mais a energia.', 37, 'bateria.*nobreak|nobreak.*bateria'),
      ('Cilindro / unidade de imagem', 'un', 'Peça da impressora laser que gasta com o uso (impressão manchada ou falhando). Informe o modelo.', 38, 'cilindro|drum|unidade de imagem'),
      ('Conector RJ45 (com capa)', 'un', 'Conector para montar ou consertar cabo de rede.', 39, 'rj ?45'),
      ('Abraçadeiras de nylon', 'pacote', 'Para organizar cabos (enforca-gato).', 40, 'abra[cç]adeira|enforca'),
      ('Fita isolante', 'rolo', 'Para isolar emendas e organizar cabos.', 41, 'fita isolante'),
      ('Álcool isopropílico', 'frasco', 'Limpeza de telas, teclados e placas.', 42, 'isoprop'),
      ('Flanela / pano de limpeza de telas', 'un', 'Pano que não risca, para telas e monitores.', 43, 'flanela|limpa.?tela'),
      ('Pasta térmica', 'un', 'Para a manutenção de computadores que esquentam.', 44, 'pasta t[eé]rmica')
    ) AS v(name, unit, descr, ord, chave)
    WHERE NOT EXISTS (SELECT 1 FROM materials m WHERE m.name ~* v.chave OR lower(m.name) = lower(v.name));
    INSERT INTO schema_marcos (nome) VALUES ('consumiveis_sugeridos');
  END IF;
END $marco$;

-- Detalhe do item do pedido (30/11/2026): a metragem do cabo e a impressora do toner / cilindro.
--   detalhe = o texto que aparece ao lado do nome ("3 m", "impressora ORC-0012 · HP M428").
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS detalhe TEXT;
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS metragem NUMERIC(6,1);
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS para_asset_id BIGINT REFERENCES assets(id) ON DELETE SET NULL;

-- Catálogo genérico (30/11/2026): equipamentos, periféricos e consumíveis comuns nos postos, na conveniência e nos restaurantes.
--   Nomes genéricos (sem marca). Só entra o que ainda não existe com nome parecido. O administrador muda em Cadastros > Materiais.
DO $marco$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'catalogo_generico') THEN
    INSERT INTO materials (name, unit, description, sort_order, tipo, asset_type)
    SELECT v.name, 'un', v.descr, v.ord, v.tipo, v.tp FROM (VALUES
      ('Impressora multifuncional', 'Imprime, copia e digitaliza (escritório).', 26, 'equipamento', 'PRINTER', 'multifuncional'),
      ('Impressora térmica (PDV)', 'Impressora de cupom do caixa.', 27, 'equipamento', 'PRINTER', 'impressora t[eé]rmica'),
      ('Impressora de etiquetas', 'Para etiquetas de preço e de gôndola.', 28, 'equipamento', 'PRINTER', 'impressora de etiqueta'),
      ('Mini PC', 'Computador pequeno (caixa, cardápio, painel).', 29, 'equipamento', 'COMPUTER', 'mini ?pc'),
      ('Tablet', 'Tablet para comanda, pedidos ou conferência.', 30, 'equipamento', 'MOBILE_DEVICE', 'tablet'),
      ('Roteador', 'Roteador de internet do local.', 31, 'equipamento', 'NETWORK_DEVICE', 'roteador'),
      ('Switch de rede', 'Distribui a rede cabeada para os equipamentos.', 32, 'equipamento', 'NETWORK_DEVICE', 'switch'),
      ('Access point (Wi-Fi)', 'Antena de Wi-Fi para ampliar o sinal.', 33, 'equipamento', 'NETWORK_DEVICE', 'access point|ponto de acesso'),
      ('Servidor', 'Servidor local (sistema do posto, arquivos).', 34, 'equipamento', 'SERVER', 'servidor'),
      ('TV / monitor de cardápio', 'Tela de cardápio ou de preços.', 35, 'equipamento', 'MONITOR', 'card[aá]pio|\btv\b'),
      ('Estabilizador', 'Protege os equipamentos de variação de energia.', 36, 'equipamento', 'UPS', 'estabilizador'),
      ('Câmera de segurança', 'Câmera do circuito interno (CFTV).', 37, 'equipamento', 'OTHER', 'c[aâ]mera de seguran|cftv'),
      ('Mouse sem fio', 'Mouse com receptor USB (usa pilha).', 8, 'periferico', NULL, 'mouse sem fio'),
      ('Teclado sem fio', 'Teclado com receptor USB (usa pilha).', 9, 'periferico', NULL, 'teclado sem fio'),
      ('Kit teclado e mouse', 'Teclado e mouse juntos.', 10, 'periferico', NULL, 'kit teclado'),
      ('Teclado numérico', 'Teclado só de números (caixa).', 11, 'periferico', NULL, 'teclado num'),
      ('Webcam', 'Câmera para reunião e atendimento por vídeo.', 12, 'periferico', NULL, 'webcam'),
      ('Leitor de código de barras', 'Leitor do caixa (USB).', 13, 'periferico', NULL, 'leitor de c[oó]digo'),
      ('Gaveta de dinheiro (PDV)', 'Gaveta do caixa ligada à impressora.', 14, 'periferico', NULL, 'gaveta'),
      ('Caixa de som', 'Caixa de som para o computador.', 15, 'periferico', NULL, 'caixa de som'),
      ('Cabo HDMI', 'Liga o computador ao monitor ou à TV.', 16, 'periferico', NULL, 'cabo hdmi'),
      ('Cabo VGA', 'Cabo de vídeo para monitor antigo.', 17, 'periferico', NULL, 'cabo vga'),
      ('Cabo de força', 'Cabo de energia do computador, monitor ou impressora.', 18, 'periferico', NULL, 'cabo de for[cç]a'),
      ('Cabo USB', 'Cabo USB (impressora, leitor, celular).', 19, 'periferico', NULL, 'cabo usb'),
      ('Adaptador HDMI-VGA', 'Liga uma saída HDMI num monitor VGA.', 20, 'periferico', NULL, 'adaptador'),
      ('Extensão / filtro de linha', 'Régua de tomadas com proteção.', 21, 'periferico', NULL, 'extens[aã]o|filtro de linha'),
      ('Carregador de notebook', 'Fonte do notebook (informe o modelo).', 22, 'periferico', NULL, 'carregador'),
      ('Fonte de alimentação (PC)', 'Fonte interna do computador.', 23, 'periferico', NULL, 'fonte de alimenta'),
      ('Hub USB', 'Mais portas USB no computador.', 24, 'periferico', NULL, 'hub'),
      ('Pen drive', 'Para levar arquivos.', 25, 'periferico', NULL, 'pen ?drive'),
      ('HD externo', 'Backup e arquivos grandes.', 26, 'periferico', NULL, 'hd externo'),
      ('SSD', 'Disco para deixar o computador mais rápido.', 27, 'periferico', NULL, '\bssd\b'),
      ('Memória RAM', 'Mais memória para o computador.', 28, 'periferico', NULL, 'mem[oó]ria'),
      ('Suporte de monitor', 'Suporte de mesa ou de parede.', 29, 'periferico', NULL, 'suporte'),
      ('Mousepad', 'Base para o mouse.', 30, 'periferico', NULL, 'mousepad|mouse pad'),
      ('Refil de tinta (impressora tanque)', 'Tinta para impressora de tanque. Informe a cor e o modelo.', 45, 'consumivel', NULL, 'refil'),
      ('Fita dupla face', 'Para fixar etiquetas, cabos e suportes.', 46, 'consumivel', NULL, 'dupla face')
    ) AS v(name, descr, ord, tipo, tp, chave)
    WHERE NOT EXISTS (SELECT 1 FROM materials m WHERE m.name ~* v.chave OR lower(m.name) = lower(v.name));
    INSERT INTO schema_marcos (nome) VALUES ('catalogo_generico');
  END IF;
END $marco$;

-- Integração SGO (30/11/2026): pedidos de TI que chegam do SGO Operação Postos e do SGO Restaurantes
--   pela API pública /api/publico/sgo (cabeçalho x-sge-chave). Uma chave por origem; só o hash SHA-256 fica aqui.
--   user_id: o usuário da integração daquela origem (abre os chamados; não faz login).
CREATE TABLE IF NOT EXISTS integracao_chaves (
    origem      TEXT PRIMARY KEY CHECK (origem IN ('sgo_postos','sgo_restaurantes')),
    chave_hash  TEXT,
    user_id     BIGINT REFERENCES users(id) ON DELETE SET NULL,
    gerada_em   TIMESTAMPTZ,
    gerada_por  BIGINT REFERENCES users(id) ON DELETE SET NULL,
    ultimo_uso  TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_integracao_chave_hash ON integracao_chaves (chave_hash) WHERE chave_hash IS NOT NULL;
-- o chamado guarda de onde veio, quem pediu de verdade, onde exatamente e a avaliação do SGO
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS origem TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS id_externo TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS sgo_categoria TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS solicitante_nome TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS solicitante_contato TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS local_detalhe TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS melhor_horario TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS avaliacao_nota SMALLINT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS avaliacao_comentario TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS avaliado_em TIMESTAMPTZ;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS cancelamento_motivo TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_tickets_origem_externo ON tickets (origem, id_externo) WHERE origem IS NOT NULL;

-- Requisição para uma pessoa (02/12/2026): na entrega o item fica com ela (sai do local)
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS para_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS para_nome TEXT;

-- Compra (01/12/2026): fornecedor e nota fiscal, na linha do pedido e no item (preenchidos ao "Receber" na ORCIM)
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS fornecedor TEXT;
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS nota_fiscal TEXT;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS fornecedor TEXT;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS nota_fiscal TEXT;

-- Etiqueta da empresa (01/12/2026): além da etiqueta da ORCIM (asset_tag), a etiqueta que a própria empresa cola
--   no item (ex.: a do Grupo Beija-flor). Qualquer uma das duas acha o item (SGO, busca, abrir chamado).
--   Única dentro da empresa. As duas sempre em maiúsculas (a busca não liga para maiúscula/minúscula).
ALTER TABLE assets ADD COLUMN IF NOT EXISTS etiqueta_empresa TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_assets_etiqueta_empresa ON assets (entity_id, upper(etiqueta_empresa)) WHERE etiqueta_empresa IS NOT NULL;
-- etiqueta da ORCIM em maiúsculas (só onde não fica repetida com outra)
UPDATE assets a SET asset_tag = upper(a.asset_tag)
 WHERE a.asset_tag <> upper(a.asset_tag)
   AND NOT EXISTS (SELECT 1 FROM assets b WHERE b.id <> a.id AND upper(b.asset_tag) = upper(a.asset_tag));

-- Menu de feedback (semanas de teste, 02/12/2026): dúvidas, reclamações e sugestões sobre o sistema; só o administrador mestre lê
CREATE TABLE IF NOT EXISTS feedbacks (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  user_nome TEXT,
  perfil TEXT,
  local_nome TEXT,
  tipo TEXT NOT NULL DEFAULT 'outro',
  texto TEXT NOT NULL,
  tela TEXT,
  tela_nome TEXT,
  lido BOOLEAN NOT NULL DEFAULT FALSE,
  lido_em TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_feedbacks_data ON feedbacks (created_at DESC);
-- (03/12/2026) situação do feedback (o mestre marca; quem mandou não recebe resposta), a versão do sistema e a data
--   dessa atualização em cada feedback, e o menu que o mestre liga e desliga em Configurações (começa ligado)
ALTER TABLE feedbacks ADD COLUMN IF NOT EXISTS situacao TEXT NOT NULL DEFAULT 'novo';
ALTER TABLE feedbacks DROP CONSTRAINT IF EXISTS feedbacks_situacao_check;
ALTER TABLE feedbacks ADD CONSTRAINT feedbacks_situacao_check CHECK (situacao IN ('novo','lido','em_analise','implementado','recusado'));
ALTER TABLE feedbacks ADD COLUMN IF NOT EXISTS situacao_em TIMESTAMPTZ;
ALTER TABLE feedbacks ADD COLUMN IF NOT EXISTS situacao_por BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE feedbacks ADD COLUMN IF NOT EXISTS versao TEXT;
ALTER TABLE feedbacks ADD COLUMN IF NOT EXISTS versao_data TIMESTAMPTZ;
UPDATE feedbacks SET situacao = 'lido', situacao_em = lido_em WHERE lido AND situacao = 'novo';
CREATE INDEX IF NOT EXISTS idx_feedbacks_situacao ON feedbacks (situacao);
INSERT INTO settings (key, value) VALUES ('feedback.enabled', 'true') ON CONFLICT (key) DO NOTHING;

-- Traçado das rotas pelas ruas (OSRM), guardado por sequência de pontos: a mesma sequência não é pedida de novo (02/12/2026)
CREATE TABLE IF NOT EXISTS rota_tracados (
  chave TEXT PRIMARY KEY,
  pontos JSONB NOT NULL,
  geometria JSONB NOT NULL,
  distancia_m NUMERIC NOT NULL,
  duracao_s NUMERIC NOT NULL,
  trechos JSONB NOT NULL,
  fonte TEXT NOT NULL DEFAULT 'osrm',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Integração SGO, fase 1 (02/12/2026)
--   CNPJ de cada Localização: o SGO acha o local do gerente por ele (14 caracteres, sem pontuação; sem repetir entre locais ativos)
ALTER TABLE locations ADD COLUMN IF NOT EXISTS cnpj TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_locations_cnpj_ativo ON locations (cnpj) WHERE active AND cnpj IS NOT NULL;
--   tipo de cada notificação (aberto, tecnico, situacao, comentario, item, previsao, manutencao, visita): o SGO repassa ao gerente
ALTER TABLE inapp_notifications ADD COLUMN IF NOT EXISTS tipo TEXT;
CREATE INDEX IF NOT EXISTS idx_inapp_ticket ON inapp_notifications (ticket_id);
--   dados do aviso (ex.: os campos alterados num pedido do SGO), para a integração repassar
ALTER TABLE inapp_notifications ADD COLUMN IF NOT EXISTS dados JSONB;
--   pedido do SGO cujo CNPJ não bateu com nenhum local ("chamado perdido": a TI escolhe o local): o CNPJ e a unidade que vieram
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS sgo_cnpj TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS sgo_unidade TEXT;
--   aviso na hora (opcional): o endereço do SGO e a chave que a Central manda no cabeçalho x-central-chave
ALTER TABLE integracao_chaves ADD COLUMN IF NOT EXISTS aviso_url TEXT;
ALTER TABLE integracao_chaves ADD COLUMN IF NOT EXISTS aviso_chave TEXT;

-- Perfis: quem é da ORCIM faz o trabalho de TI, quem é da empresa cliente acompanha (02/12/2026). Uma vez só.
--   Gestor: sai triagem e técnico, situação e fechar, preço e senhas, mexer em equipamentos;
--           continua com painel/score/rotas, causas e notas, relatório de custos, estoque e dar baixa.
--   Moderador: ganha relatório de custos, preço e senhas, assumir e atender chamados.
--   Técnico: ganha triagem, relatório de custos, mudar a situação de qualquer chamado.
DO $marco$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'perfis_orcim_empresa') THEN
    INSERT INTO role_permissions (role_key, permission, allowed, updated_at)
    SELECT 'manager', p, FALSE, now()
      FROM unnest(ARRAY['ticket.triage','ticket.assign','ticket.status_any','ticket.resolve_direct','inventory.secrets','inventory.manage']) AS p
    ON CONFLICT (role_key, permission) DO UPDATE SET allowed = FALSE, updated_at = now();
    INSERT INTO role_permissions (role_key, permission, allowed, updated_at)
    SELECT r, p, TRUE, now()
      FROM (VALUES ('manager','dashboard.view'), ('manager','ticket.rating'), ('manager','stock.report'), ('manager','stock.withdraw'),
                   ('moderator','stock.report'), ('moderator','inventory.secrets'), ('moderator','ticket.take'), ('moderator','ticket.work'),
                   ('technician','ticket.triage'), ('technician','stock.report'), ('technician','ticket.status_any')) AS v(r, p)
    ON CONFLICT (role_key, permission) DO UPDATE SET allowed = TRUE, updated_at = now();
    INSERT INTO schema_marcos (nome) VALUES ('perfis_orcim_empresa');
  END IF;
END $marco$;

-- SGO: os pedidos são da unidade, não da pessoa (02/12/2026). O chamado fica no nome do usuário do local
--   (Localizações > usuário do posto, com o nome do local) e todos do SGO ligados àquela unidade comentam por ele.
--   autor_externo = quem escreveu no SGO (o texto do comentário leva "(comentário de Fulano pelo sistema do Grupo Beija-flor)")
ALTER TABLE ticket_messages ADD COLUMN IF NOT EXISTS autor_externo TEXT;
--   id_externo = o id do comentário no SGO (mandar de novo o mesmo não duplica)
ALTER TABLE ticket_messages ADD COLUMN IF NOT EXISTS id_externo TEXT;

-- (03/12/2026) Sai da tela de abrir chamado a categoria "Equipamentos ou periféricos": mouse ou teclado com defeito se
--   pede outro em Requisição de materiais; monitor, leitor ou outro equipamento com etiqueta vai em Solicitar manutenção.
--   Uma vez só (o admin pode ligar de novo em Categorias); os chamados antigos continuam com ela.
DO $marco$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'sem_categoria_perifericos') THEN
    UPDATE categories SET active = FALSE WHERE kind = 'simple' AND lower(name) = lower('Equipamentos ou periféricos');
    INSERT INTO schema_marcos (nome) VALUES ('sem_categoria_perifericos');
  END IF;
END $marco$;

-- (03/12/2026) Permissões travadas pelo lado do perfil (server/permissions.js, FIXAS): a equipe da ORCIM (Moderador e
--   Técnico) sempre vê os chamados de todas as empresas, o menu "Chamados"; a empresa cliente (Gestor e Usuário) nunca
--   vê as outras empresas nem transfere itens entre locais. O servidor já confere assim; aqui a tabela fica igual.
INSERT INTO role_permissions (role_key, permission, allowed, updated_at)
SELECT r, p, a, now()
  FROM (VALUES ('moderator','ticket.view_all',TRUE), ('technician','ticket.view_all',TRUE),
               ('manager','ticket.view_all',FALSE), ('user','ticket.view_all',FALSE),
               ('manager','stock.transfer',FALSE), ('user','stock.transfer',FALSE)) AS v(r, p, a)
ON CONFLICT (role_key, permission) DO UPDATE SET allowed = EXCLUDED.allowed, updated_at = now()
  WHERE role_permissions.allowed IS DISTINCT FROM EXCLUDED.allowed;

-- (03/12/2026) Abrir chamado: quem está pedindo, opcional (a conta do local é usada por várias pessoas).
--   contato_whatsapp = só os números com o DDD, sem o 55 (ex.: 31999998888); o técnico chama pelo botão do chamado
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS contato_nome TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS contato_whatsapp TEXT;
-- (07/12/2026) e o cargo (opcional): gerente, caixa, frentista... o técnico sabe com quem está falando
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS contato_cargo TEXT;

-- (03/12/2026) Testes: o administrador mestre cria cada teste (nome e datas) no Menu de feedback. O teste do dia aparece
--   no menu lateral e num aviso por aparelho, uma vez por dia; cada feedback guarda em qual teste foi escrito.
CREATE TABLE IF NOT EXISTS testes (
  id BIGSERIAL PRIMARY KEY,
  nome TEXT NOT NULL,
  descricao TEXT,
  inicio DATE NOT NULL,
  fim DATE NOT NULL,
  criado_por BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (fim >= inicio)
);
ALTER TABLE feedbacks ADD COLUMN IF NOT EXISTS teste_id BIGINT REFERENCES testes(id) ON DELETE SET NULL;

-- (03/12/2026) Pop-ups de avisos (Sistema > Configurar pop-up de avisos): só a equipe da ORCIM cadastra.
--   frequencia: imediato (aparece na hora para quem está logado e no próximo login), uma_vez, diario, semanal
--   (nos dias_semana, 0 = domingo) ou mensal (no dia_mes); entre inicio e fim. trava_segundos: quanto tempo fica
--   na tela antes de poder fechar (0 = fecha na hora). votacao: joinha para cima ou para baixo.
--   publico: todos, orcim (equipe) ou empresa (gestores e usuários). Anexos: fotos e PDF.
--   aviso_eventos registra quem viu, fechou (e em quantos segundos), votou e baixou cada anexo.
CREATE TABLE IF NOT EXISTS avisos (
  id BIGSERIAL PRIMARY KEY,
  titulo TEXT NOT NULL,
  mensagem TEXT NOT NULL DEFAULT '',
  frequencia TEXT NOT NULL DEFAULT 'uma_vez' CHECK (frequencia IN ('imediato','uma_vez','diario','semanal','mensal')),
  dias_semana SMALLINT[] NOT NULL DEFAULT '{}',
  dia_mes SMALLINT CHECK (dia_mes BETWEEN 1 AND 31),
  inicio DATE NOT NULL DEFAULT CURRENT_DATE,
  fim DATE,
  trava_segundos INT NOT NULL DEFAULT 0 CHECK (trava_segundos BETWEEN 0 AND 600),
  votacao BOOLEAN NOT NULL DEFAULT FALSE,
  publico TEXT NOT NULL DEFAULT 'todos' CHECK (publico IN ('todos','orcim','empresa')),
  status TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho','publicado','pausado','encerrado')),
  publicado_em TIMESTAMPTZ,
  criado_por BIGINT REFERENCES users(id) ON DELETE SET NULL,
  criado_por_nome TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS aviso_anexos (
  id BIGSERIAL PRIMARY KEY,
  aviso_id BIGINT NOT NULL REFERENCES avisos(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  arquivo TEXT NOT NULL,
  mime TEXT,
  tamanho INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS aviso_eventos (
  id BIGSERIAL PRIMARY KEY,
  aviso_id BIGINT NOT NULL REFERENCES avisos(id) ON DELETE CASCADE,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  user_nome TEXT,
  acao TEXT NOT NULL CHECK (acao IN ('exibido','fechado','voto_cima','voto_baixo','baixou_anexo')),
  anexo_id BIGINT,
  anexo_nome TEXT,
  segundos INT,
  periodo TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS aviso_eventos_aviso_user ON aviso_eventos (aviso_id, user_id, acao, periodo);
CREATE TABLE IF NOT EXISTS aviso_votos (
  aviso_id BIGINT NOT NULL REFERENCES avisos(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  voto SMALLINT NOT NULL CHECK (voto IN (-1, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (aviso_id, user_id)
);

-- =====================================================================
-- (03/12/2026) Categorias do inventário: cadastradas na tela (Cadastros > Materiais > Categorias)
--   Cada uma é de um dos 3 tipos de item (equipamento, periférico ou consumível) e tem um ícone.
--   As 11 primeiras vêm do sistema (as chaves em inglês são as que já estavam nos itens); dá para mudar o nome e o ícone.
-- =====================================================================
CREATE TABLE IF NOT EXISTS inv_categorias (
  chave TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  icone TEXT NOT NULL DEFAULT 'bi-box',
  grupo TEXT NOT NULL DEFAULT 'equipamento' CHECK (grupo IN ('equipamento','periferico','consumivel')),
  ordem INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_categorias_nome ON inv_categorias (grupo, lower(nome));
INSERT INTO inv_categorias (chave, nome, icone, grupo, ordem) VALUES
  ('COMPUTER', 'Computador', 'bi-pc-display', 'equipamento', 10),
  ('NOTEBOOK', 'Notebook', 'bi-laptop', 'equipamento', 20),
  ('SERVER', 'Servidor', 'bi-hdd-rack', 'equipamento', 30),
  ('PRINTER', 'Impressora', 'bi-printer', 'equipamento', 40),
  ('MONITOR', 'Monitor', 'bi-display', 'equipamento', 50),
  ('UPS', 'Nobreak', 'bi-battery-charging', 'equipamento', 60),
  ('NETWORK_DEVICE', 'Rede', 'bi-router', 'equipamento', 70),
  ('MOBILE_DEVICE', 'Celular / tablet', 'bi-phone', 'equipamento', 80),
  ('OTHER', 'Outro', 'bi-box', 'equipamento', 90),
  ('PERIPHERAL', 'Periférico / acessório', 'bi-mouse2', 'periferico', 100),
  ('CONSUMIVEL', 'Consumível', 'bi-droplet-half', 'consumivel', 110)
ON CONFLICT (chave) DO NOTHING;
-- todo material tem categoria: periférico e consumível sem categoria ficam com a padrão do tipo
UPDATE materials SET asset_type = 'PERIPHERAL' WHERE tipo = 'periferico' AND asset_type IS NULL;
UPDATE materials SET asset_type = 'CONSUMIVEL' WHERE tipo = 'consumivel' AND asset_type IS NULL;

-- (04/12/2026) Pedidos: cotações de preço do item (equipamento): [{ loja, preco, link, escolhida }]; a escolhida vira o preço
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS cotacoes JSONB NOT NULL DEFAULT '[]'::jsonb;

-- =====================================================================
-- Catálogo por categorias (07/12/2026): periféricos e consumíveis ganham categorias com ícone (antes, uma só para cada tipo),
--   e equipamentos ganham "Câmera de segurança". Os materiais e os itens do inventário que estavam na categoria genérica
--   passam para a certa pelo nome, e entram produtos novos em cada categoria. Nada que o administrador já mudou é mexido.
-- =====================================================================
DO $marco$
DECLARE r RECORD;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'catalogo_por_categorias') THEN
    INSERT INTO inv_categorias (chave, nome, icone, grupo, ordem) VALUES
      ('CAMERA', 'Câmera de segurança', 'bi-camera-video', 'equipamento', 85),
      ('MOUSE', 'Mouse', 'bi-mouse2', 'periferico', 110),
      ('TECLADO', 'Teclado', 'bi-keyboard', 'periferico', 120),
      ('CABO', 'Cabos', 'bi-plug', 'periferico', 130),
      ('ADAPTADOR', 'Adaptadores e hubs', 'bi-usb-symbol', 'periferico', 140),
      ('AUDIO', 'Fone e caixa de som', 'bi-headset', 'periferico', 150),
      ('WEBCAM', 'Webcam', 'bi-webcam', 'periferico', 160),
      ('PDV', 'Caixa / PDV (leitor, gaveta)', 'bi-upc-scan', 'periferico', 170),
      ('ENERGIA', 'Energia (fonte, carregador, filtro)', 'bi-lightning-charge', 'periferico', 180),
      ('ARMAZENAMENTO', 'Pendrive e HD', 'bi-device-hdd', 'periferico', 190),
      ('TONER', 'Toner e cartuchos', 'bi-droplet-half', 'consumivel', 210),
      ('PAPEL', 'Papel e bobinas', 'bi-receipt', 'consumivel', 220),
      ('ETIQUETA', 'Etiquetas e ribbon', 'bi-tags', 'consumivel', 230),
      ('PILHA', 'Pilhas e baterias', 'bi-battery-half', 'consumivel', 240),
      ('LIMPEZA', 'Limpeza', 'bi-stars', 'consumivel', 250),
      ('INSTALACAO', 'Rede e instalação', 'bi-ethernet', 'consumivel', 260),
      ('MANUT_CONS', 'Manutenção (pasta térmica)', 'bi-thermometer-half', 'consumivel', 270)
    ON CONFLICT DO NOTHING;
    -- a genérica de cada tipo vira "Outros" e vai para o fim (só se ainda tem o nome de fábrica)
    UPDATE inv_categorias SET nome = 'Outros periféricos', ordem = 199, updated_at = now() WHERE chave = 'PERIPHERAL' AND nome = 'Periférico / acessório';
    UPDATE inv_categorias SET nome = 'Outros consumíveis', ordem = 299, updated_at = now() WHERE chave = 'CONSUMIVEL' AND nome = 'Consumível';
    -- quem estava na genérica vai para a categoria certa pelo nome (a primeira regra que bater vale)
    FOR r IN SELECT * FROM (VALUES
        (1, 'CAMERA', 'OTHER', 'c[aâ]mera de seguran|cftv|\mdvr\M|\mnvr\M'),
        (2, 'TECLADO', 'PERIPHERAL', 'teclado'),
        (3, 'MOUSE', 'PERIPHERAL', 'mouse'),
        (4, 'ADAPTADOR', 'PERIPHERAL', 'adaptador|conversor|\mhub\M|extensor|splitter'),
        (5, 'ENERGIA', 'PERIPHERAL', 'carregador|\mfonte\M|extens[aã]o|filtro de linha|r[ée]gua'),
        (6, 'CABO', 'PERIPHERAL', '\mcabo'),
        (7, 'AUDIO', 'PERIPHERAL', '\mfone|headset|caixa de som|microfone'),
        (8, 'WEBCAM', 'PERIPHERAL', 'webcam'),
        (9, 'PDV', 'PERIPHERAL', 'leitor|gaveta|pin ?pad'),
        (10, 'ARMAZENAMENTO', 'PERIPHERAL', 'pen ?drive|hd externo|\mssd\M|cart[aã]o de mem'),
        (11, 'ETIQUETA', 'CONSUMIVEL', 'etiqueta|ribbon'),
        (12, 'TONER', 'CONSUMIVEL', 'toner|cartucho|tinta|cilindro|drum|unidade de imagem|refil'),
        (13, 'PAPEL', 'CONSUMIVEL', 'papel|bobina'),
        (14, 'PILHA', 'CONSUMIVEL', 'pilha|bateria'),
        (15, 'LIMPEZA', 'CONSUMIVEL', '[aá]lcool|isoprop|flanela|limpa|\mpano\M|ar comprimido'),
        (16, 'INSTALACAO', 'CONSUMIVEL', 'rj ?45|conector|abra[cç]adeira|fita isolante|canaleta|dupla face'),
        (17, 'MANUT_CONS', 'CONSUMIVEL', 'pasta t[eé]rmica')
      ) AS v(ord, chave, generica, padrao) ORDER BY ord
    LOOP
      IF EXISTS (SELECT 1 FROM inv_categorias WHERE chave = r.chave) THEN
        UPDATE materials SET asset_type = r.chave WHERE asset_type = r.generica AND name ~* r.padrao;
        UPDATE assets SET type = r.chave WHERE type = r.generica AND name ~* r.padrao;
      END IF;
    END LOOP;
    -- produtos novos em cada categoria (só entra o que ainda não existe com nome parecido)
    INSERT INTO materials (name, unit, description, sort_order, tipo, asset_type, icone)
    SELECT v.name, v.unit, v.descr, v.ord, v.tipo, v.tp, v.icone FROM (VALUES
      ('Computador all-in-one', 'un', 'Computador com a tela junto (caixa, escritório).', 38, 'equipamento', 'COMPUTER', 'bi-pc-display', 'all.?in.?one'),
      ('DVR / NVR (gravador das câmeras)', 'un', 'Grava as imagens das câmeras de segurança.', 39, 'equipamento', 'CAMERA', 'bi-hdd-network', '\mdvr\M|\mnvr\M'),
      ('Modem / ONU de internet', 'un', 'Aparelho da operadora que traz a internet ao local.', 40, 'equipamento', 'NETWORK_DEVICE', 'bi-router', 'modem|\monu\M'),
      ('Mouse pad', 'un', 'Base para o mouse.', 50, 'periferico', 'MOUSE', 'bi-mouse2', 'mouse ?pad'),
      ('Capa protetora de teclado', 'un', 'Capa de silicone para o teclado do caixa (poeira e líquidos).', 51, 'periferico', 'TECLADO', 'bi-keyboard', 'capa.*teclado'),
      ('Cabo DisplayPort', 'un', 'Cabo de vídeo para monitores mais novos.', 52, 'periferico', 'CABO', 'bi-plug', 'displayport'),
      ('Cabo serial (RS-232)', 'un', 'Cabo de impressora fiscal ou balança antiga.', 53, 'periferico', 'CABO', 'bi-plug', 'serial|rs.?232'),
      ('Cabo de impressora USB (A-B)', 'un', 'Cabo USB da impressora (ponta quadrada).', 54, 'periferico', 'CABO', 'bi-plug', 'usb.*a.?b|impressora usb'),
      ('Hub USB', 'un', 'Aumenta o número de portas USB.', 55, 'periferico', 'ADAPTADOR', 'bi-usb-symbol', '\mhub\M'),
      ('Adaptador USB-serial', 'un', 'Liga equipamento serial (impressora, balança) numa porta USB.', 56, 'periferico', 'ADAPTADOR', 'bi-usb-symbol', 'usb.?serial'),
      ('Adaptador Wi-Fi USB', 'un', 'Coloca Wi-Fi em computador que não tem.', 57, 'periferico', 'ADAPTADOR', 'bi-wifi', 'wi.?fi usb|adaptador wi'),
      ('Headset USB', 'un', 'Fone com microfone para atendimento e reuniões.', 58, 'periferico', 'AUDIO', 'bi-headset', 'headset usb'),
      ('Leitor de código de barras sem fio', 'un', 'Leitor do caixa sem fio.', 59, 'periferico', 'PDV', 'bi-upc-scan', 'leitor.*sem fio'),
      ('PIN pad / leitor de cartão', 'un', 'Onde o cliente passa o cartão e digita a senha (TEF).', 60, 'periferico', 'PDV', 'bi-credit-card', 'pin ?pad'),
      ('Fonte de alimentação 12V', 'un', 'Fonte de roteador, câmera ou switch (informe a tensão).', 61, 'periferico', 'ENERGIA', 'bi-lightning-charge', '\mfonte\M'),
      ('Carregador de celular', 'un', 'Carregador com cabo (informe o tipo de conector).', 62, 'periferico', 'ENERGIA', 'bi-lightning-charge', 'carregador de celular'),
      ('Pendrive', 'un', 'Para levar arquivos (informe o tamanho).', 63, 'periferico', 'ARMAZENAMENTO', 'bi-usb-drive', 'pen ?drive'),
      ('HD externo', 'un', 'Para cópia de segurança dos arquivos.', 64, 'periferico', 'ARMAZENAMENTO', 'bi-device-hdd', 'hd externo'),
      ('SSD', 'un', 'Disco para deixar o computador mais rápido.', 65, 'periferico', 'ARMAZENAMENTO', 'bi-device-ssd', '\mssd\M'),
      ('Cartucho de tinta', 'un', 'Cartucho de impressora jato de tinta (informe o modelo).', 70, 'consumivel', 'TONER', 'bi-droplet', 'cartucho de tinta'),
      ('Tinta para impressora tanque (refil)', 'frasco', 'Garrafa de tinta da impressora com tanque.', 71, 'consumivel', 'TONER', 'bi-droplet-half', 'refil|tanque'),
      ('Etiqueta de gôndola (preço)', 'rolo', 'Etiquetas de preço da prateleira.', 72, 'consumivel', 'ETIQUETA', 'bi-tags', 'g[oô]ndola'),
      ('Bateria 9V', 'un', 'Para microfone sem fio e outros aparelhos.', 73, 'consumivel', 'PILHA', 'bi-battery-half', '\m9 ?v\M'),
      ('Spray de ar comprimido', 'un', 'Tira o pó de teclados e computadores.', 74, 'consumivel', 'LIMPEZA', 'bi-wind', 'ar comprimido'),
      ('Limpa contatos', 'un', 'Spray para limpar contatos e conectores.', 75, 'consumivel', 'LIMPEZA', 'bi-stars', 'limpa contato'),
      ('Canaleta', 'barra', 'Esconde e organiza os fios na parede.', 76, 'consumivel', 'INSTALACAO', 'bi-ethernet', 'canaleta'),
      ('Fita dupla face', 'rolo', 'Para fixar canaleta e equipamentos leves.', 77, 'consumivel', 'INSTALACAO', 'bi-ethernet', 'dupla face')
    ) AS v(name, unit, descr, ord, tipo, tp, icone, chave)
    WHERE EXISTS (SELECT 1 FROM inv_categorias c WHERE c.chave = v.tp)
      AND NOT EXISTS (SELECT 1 FROM materials m WHERE m.name ~* v.chave OR lower(m.name) = lower(v.name));
    INSERT INTO schema_marcos (nome) VALUES ('catalogo_por_categorias');
  END IF;
END $marco$;

-- =====================================================================
-- Categorias padrão novas (07/12/2026, marco categorias_pdv_cameras_ponto). Poucas categorias, largas: o detalhe vai
--   na descrição do chamado. Só entram as que mudam quem atende ou como: Caixa/PDV e maquininha (o que mais para
--   um posto), câmeras (CFTV, também pedido de imagem gravada), relógio de ponto (aparelho próprio, afeta o RH) e
--   funcionário novo ou que saiu (não é erro: é uma lista de acessos para criar ou bloquear). Cada uma aponta para a
--   sua categoria detalhada (a equipe vê). Só entra o que ainda não existe com o mesmo nome; o administrador muda a
--   ordem e o texto em Cadastros > Categorias. "Sistema ou programa" deixa de citar o PDV nos exemplos (se ainda
--   forem os de fábrica).
-- =====================================================================
DO $marco$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'categorias_pdv_cameras_ponto') THEN
    INSERT INTO categories (name, icon, description, examples, sort_order, kind, maps_to_id, active)
    SELECT v.name, v.icon, v.description, v.examples, v.ord, 'simple', chama_ensure_category(v.path), TRUE
    FROM (VALUES
      ('Caixa, PDV ou maquininha', '💳', 'O caixa não abre, a maquininha não passa cartão ou o cupom não imprime.',
       'PDV travado; maquininha sem sinal; Pix não confirma; leitor de código não lê; gaveta não abre', 9, ARRAY['Software', 'Caixa / PDV']),
      ('Câmeras (CFTV)', '📹', 'Câmera sem imagem, gravador parado ou pedido de imagem gravada.',
       'Câmera preta; DVR não grava; ver a câmera pelo celular; imagem gravada de um dia', 10, ARRAY['Infraestrutura', 'Câmeras (CFTV)']),
      ('Relógio de ponto', '🕐', 'O ponto não registra, travou ou está sem papel.',
       'Não lê a digital; horário errado; sem bobina; não exporta as batidas', 11, ARRAY['Hardware', 'Relógio de ponto']),
      ('Funcionário novo ou que saiu', '👤', 'Preparar os acessos e o computador de quem chegou, ou bloquear os acessos de quem saiu.',
       'Criar e-mail e senha do sistema; liberar o PDV; bloquear os acessos do ex-funcionário', 12, ARRAY['Suporte', 'Funcionário novo ou desligado'])
    ) AS v(name, icon, description, examples, ord, path)
    WHERE NOT EXISTS (SELECT 1 FROM categories c WHERE c.kind = 'simple' AND lower(c.name) = lower(v.name));
    UPDATE categories SET examples = 'Sistema não abre; programa travando; erro ao salvar'
     WHERE kind = 'simple' AND name = 'Sistema ou programa' AND examples = 'PDV com erro; sistema não abre; programa travando';
    INSERT INTO schema_marcos (nome) VALUES ('categorias_pdv_cameras_ponto');
  END IF;
END $marco$;

-- =====================================================================
-- Antes de abrir o chamado (07/12/2026, marco checklist_antes_de_abrir): cada categoria pode ter um checklist de
--   coisas fáceis para a pessoa tentar sozinha (apertar os cabos, ver as luzes do modem, reiniciar). Ao escolher a
--   categoria no Abrir chamado, abre um pop-up: cada passo é marcado "Fiz" ou "Não consegui" (passo com espera tem
--   contagem) e o chamado só segue depois de responder tudo e do tempo mínimo. "Resolveu!" não abre chamado e conta
--   como resolvido sozinho; "Não dá para tentar agora" pede o motivo. A equipe de TI não vê o checklist.
--   categories.antes_de_abrir = { ligado, intro, tempo_minimo, passos: [{ texto, espera, foto }] }
--   checklist_resultados = cada uso (resolveu, abriu ou pulou) com as respostas; o do chamado aparece para o técnico.
--   Os exemplos de "Internet ou rede" e "Impressora ou impressão" entram desligados: a TI revisa e liga.
-- =====================================================================
ALTER TABLE categories ADD COLUMN IF NOT EXISTS antes_de_abrir JSONB;
CREATE TABLE IF NOT EXISTS checklist_resultados (
    id             BIGSERIAL PRIMARY KEY,
    category_id    BIGINT REFERENCES categories(id) ON DELETE CASCADE,
    categoria_nome TEXT,
    user_id        BIGINT REFERENCES users(id) ON DELETE SET NULL,
    entity_id      BIGINT REFERENCES entities(id) ON DELETE SET NULL,
    location_id    BIGINT REFERENCES locations(id) ON DELETE SET NULL,
    resultado      TEXT NOT NULL CHECK (resultado IN ('resolveu', 'abriu', 'pulou')),
    passos         JSONB NOT NULL DEFAULT '[]'::jsonb,
    motivo         TEXT,
    segundos       INTEGER,
    ticket_id      BIGINT REFERENCES tickets(id) ON DELETE SET NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_checklist_res_cat ON checklist_resultados(category_id, created_at);
CREATE INDEX IF NOT EXISTS idx_checklist_res_ticket ON checklist_resultados(ticket_id);
DO $marco$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'checklist_antes_de_abrir') THEN
    UPDATE categories SET antes_de_abrir = jsonb_build_object(
      'ligado', false, 'tempo_minimo', 0,
      'intro', 'Muitas vezes a internet volta em poucos minutos com estes passos. Tente cada um e marque o que fez: se não resolver, o chamado abre com tudo o que você já tentou.',
      'passos', jsonb_build_array(
        jsonb_build_object('texto', 'Veja se caiu só no seu computador ou em todos: teste no celular conectado no Wi-Fi da empresa ou em outro computador.', 'espera', 0),
        jsonb_build_object('texto', 'Confira os cabos: o cabo de rede atrás do computador e os cabos do modem e do roteador. Aperte cada um até ouvir o clique.', 'espera', 0),
        jsonb_build_object('texto', 'Olhe as luzes do modem e do roteador. Alguma está vermelha, laranja ou apagada? Se estiver, conte no chamado qual é.', 'espera', 0),
        jsonb_build_object('texto', 'Tire o modem e o roteador da tomada, espere 30 segundos e ligue de novo. Depois espere as luzes voltarem (uns 2 minutos).', 'espera', 150),
        jsonb_build_object('texto', 'Reinicie o computador e teste de novo.', 'espera', 0)))
     WHERE kind = 'simple' AND profile_id IS NULL AND name = 'Internet ou rede' AND antes_de_abrir IS NULL;
    UPDATE categories SET antes_de_abrir = jsonb_build_object(
      'ligado', false, 'tempo_minimo', 0,
      'intro', 'Boa parte dos problemas de impressão se resolve com estes passos. Tente cada um e marque o que fez.',
      'passos', jsonb_build_array(
        jsonb_build_object('texto', 'A impressora está ligada? Veja se tem papel na bandeja e se não ficou papel preso: abra as tampas e confira.', 'espera', 0),
        jsonb_build_object('texto', 'Confira os cabos: o da tomada e o cabo USB ou de rede, bem encaixados nos dois lados.', 'espera', 0),
        jsonb_build_object('texto', 'Desligue a impressora, espere 30 segundos e ligue de novo.', 'espera', 30),
        jsonb_build_object('texto', 'No computador, cancele os documentos que ficaram parados na fila de impressão e mande imprimir de novo.', 'espera', 0)))
     WHERE kind = 'simple' AND profile_id IS NULL AND name = 'Impressora ou impressão' AND antes_de_abrir IS NULL;
    INSERT INTO schema_marcos (nome) VALUES ('checklist_antes_de_abrir');
  END IF;
END $marco$;

-- =====================================================================
-- O que o chamado pode incluir (07/12/2026, marco categoria_extras): em Cadastros > Categorias, cada categoria tem duas
--   chaves, "Pedido de materiais" e "Manutenção". Ligadas, o Abrir chamado mostra logo abaixo do cartão da categoria os
--   botões para incluir um pedido de materiais (catálogo) e/ou a manutenção de um equipamento no mesmo chamado.
--   Os itens seguem pelo pedido (Meus pedidos, Pedidos, rota e entrega); a manutenção abre junto (Itens em manutenção).
--   categories.extras = { materiais, manutencao }. "Funcionário novo ou que saiu" já vem com "Pedido de materiais" ligado.
-- =====================================================================
ALTER TABLE categories ADD COLUMN IF NOT EXISTS extras JSONB;
DO $marco$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'categoria_extras') THEN
    UPDATE categories SET extras = jsonb_build_object('materiais', true, 'manutencao', false)
     WHERE kind = 'simple' AND name = 'Funcionário novo ou que saiu' AND extras IS NULL;
    INSERT INTO schema_marcos (nome) VALUES ('categoria_extras');
  END IF;
END $marco$;

-- =====================================================================
-- O que cada categoria padrão pode incluir (07/12/2026, marco categoria_extras_padrao). Regra: liga onde quem abre já
--   sabe do que precisa na hora; onde só a TI decide depois de olhar, fica desligado (o técnico usa "Adicionar item").
--   Pedido de materiais: Impressora (toner, papel), Caixa/PDV (bobina, leitor), Relógio de ponto (bobina), Funcionário novo.
--   Manutenção: Computador com problema, Impressora, Problemas elétricos (nobreak), Caixa/PDV e Câmeras.
--   Só onde ninguém configurou ainda (extras vazio ou o formato antigo, com kit); o administrador muda na lista.
-- =====================================================================
DO $marco$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'categoria_extras_padrao') THEN
    UPDATE categories c SET extras = jsonb_build_object('materiais', v.mat, 'manutencao', v.man)
      FROM (VALUES ('Computador com problema', false, true), ('Impressora ou impressão', true, true),
                   ('Problemas elétricos (nobreak ou outros)', false, true), ('Caixa, PDV ou maquininha', true, true),
                   ('Câmeras (CFTV)', false, true), ('Relógio de ponto', true, false), ('Funcionário novo ou que saiu', true, false))
           AS v(nome, mat, man)
     WHERE c.kind = 'simple' AND c.name = v.nome AND (c.extras IS NULL OR c.extras ? 'kit');
    INSERT INTO schema_marcos (nome) VALUES ('categoria_extras_padrao');
  END IF;
END $marco$;

-- (07/12/2026) Manutenção: quem pede diz se precisa de um equipamento reserva enquanto o seu está no conserto
--   (um posto não fica sem o computador do caixa ou a impressora). Aparece no chamado, em Meus pedidos e em Itens em manutenção.
ALTER TABLE manutencoes ADD COLUMN IF NOT EXISTS precisa_reserva BOOLEAN NOT NULL DEFAULT FALSE;

-- =====================================================================
-- PC de autoatendimento (07/12/2026, marco categoria_pc_autoatendimento): os totens onde o cliente faz o pedido ou tira a senha.
--   Categoria simples nova (ao lado de "Caixa, PDV ou maquininha"), apontando para Hardware > Totem de autoatendimento,
--   com "Pedido de materiais" (bobina) e "Manutenção" ligados. O checklist "Antes de abrir" já entra LIGADO: conferir os
--   cabos atrás do totem (energia, monitor, USB da tela de toque, rede), o papel e reiniciar. O administrador muda o texto,
--   os passos e as chaves em Cadastros > Categorias. Só entra se ainda não existir uma categoria com o mesmo nome.
-- =====================================================================
DO $marco$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'categoria_pc_autoatendimento') THEN
    INSERT INTO categories (name, icon, description, examples, sort_order, kind, maps_to_id, active, extras, antes_de_abrir)
    SELECT 'PC de autoatendimento (totem)', '🖥️',
           'O totem de autoatendimento está com a tela preta, travado, sem internet ou não imprime o pedido.',
           'Tela preta; a tela de toque não responde; totem sem internet; não imprime a senha ou o pedido; sistema do totem travado',
           9, 'simple', chama_ensure_category(ARRAY['Hardware', 'Totem de autoatendimento']), TRUE,
           jsonb_build_object('materiais', true, 'manutencao', true),
           jsonb_build_object(
             'ligado', true, 'tempo_minimo', 0,
             'intro', 'Muitos totens voltam a funcionar só com um cabo bem encaixado. Os cabos ficam atrás do totem (ou na portinha de trás): confira cada passo e marque o que fez. Se a portinha for trancada e você não tiver a chave, marque "Não consegui" nos passos dos cabos. Se não resolver, o chamado abre com tudo o que você já tentou.',
             'passos', jsonb_build_array(
               jsonb_build_object('texto', 'Confira a energia: o cabo da tomada do computador e o do monitor, e a tomada ou o filtro de linha (a luz do filtro deve estar acesa). O computador e o monitor estão com a luz ligada?', 'espera', 0),
               jsonb_build_object('texto', 'Confira o cabo do monitor (HDMI ou VGA) nos dois lados: atrás do monitor e no computador. Tire e encaixe de novo, bem firme.', 'espera', 0),
               jsonb_build_object('texto', 'Confira os cabos USB no computador: o da tela de toque e, se tiver, o da impressora e o do leitor de cartão ou de código. Tire e encaixe de novo.', 'espera', 0),
               jsonb_build_object('texto', 'Confira o cabo de rede (a ponta de plástico com trava) no computador do totem e na tomada de rede ou no roteador. Aperte até ouvir o clique: a luzinha ao lado do cabo deve acender ou piscar.', 'espera', 0),
               jsonb_build_object('texto', 'Se o totem imprime a senha ou o pedido, veja se tem papel (bobina) e se não ficou papel preso na impressora.', 'espera', 0),
               jsonb_build_object('texto', 'Desligue o totem (pelo botão do computador ou tirando da tomada), espere 30 segundos e ligue de novo. Espere o sistema do totem abrir (uns 2 minutos) e teste.', 'espera', 120)))
    WHERE NOT EXISTS (SELECT 1 FROM categories c WHERE c.kind = 'simple' AND lower(c.name) = lower('PC de autoatendimento (totem)'));
    INSERT INTO schema_marcos (nome) VALUES ('categoria_pc_autoatendimento');
  END IF;
END $marco$;

-- =====================================================================
-- ALCANCE DE LOCAIS POR USUARIO (09/12/2026): quem tem o perfil Usuário fica, por padrão, no local do cadastro
--   (pede entrega e vê inventário, estoque e manutenção só dele). Algumas pessoas rodam vários postos (supervisor,
--   folguista, comprador): em Cadastros > Usuários, "Locais que atende" diz onde ela pode atuar, sem mudar o perfil.
--   users.locais_alcance: 'um' (só o do cadastro, padrão) | 'lista' (o do cadastro + os de user_locations) | 'todos' (a empresa toda)
-- =====================================================================
ALTER TABLE users ADD COLUMN IF NOT EXISTS locais_alcance TEXT NOT NULL DEFAULT 'um';
DO $alcance$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_locais_alcance_check') THEN
    ALTER TABLE users ADD CONSTRAINT users_locais_alcance_check CHECK (locais_alcance IN ('um', 'lista', 'todos'));
  END IF;
END $alcance$;
CREATE TABLE IF NOT EXISTS user_locations (
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    location_id BIGINT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, location_id)
);

-- =====================================================================
-- CONSULTA OPERACIONAL (09/12/2026): grupo novo no menu, o que o posto confere antes de chamar a TI.
--   testes_internet: cada teste de velocidade (no menu Teste de internet ou no Abrir chamado), com a data, o local e quem fez.
--     nivel: ruim (muito lenta) | media (lenta) | boa | rapida; aparelho: computador | celular; origem: menu | chamado | orcim |
--     auto (23/12/2026: a conta de local faz um sozinha ao entrar)
--   sefaz_checagens: a cada 5 min, a situação da NF-e de MG no Portal Nacional (portal_nfe_mg) e se os servidores
--     da SEFAZ MG respondem (nfce_mg, nfe_mg). situacao: ok | lento | falha | sem_leitura. Guarda 7 dias.
-- =====================================================================
CREATE TABLE IF NOT EXISTS testes_internet (
    id          BIGSERIAL PRIMARY KEY,
    user_id     BIGINT REFERENCES users(id) ON DELETE SET NULL,
    entity_id   BIGINT REFERENCES entities(id) ON DELETE SET NULL,
    location_id BIGINT REFERENCES locations(id) ON DELETE SET NULL,
    down_mbps   NUMERIC(10,2) NOT NULL,
    up_mbps     NUMERIC(10,2) NOT NULL,
    ping_ms     INTEGER NOT NULL,
    nivel       TEXT NOT NULL CHECK (nivel IN ('ruim', 'media', 'boa', 'rapida')),
    aparelho    TEXT,
    origem      TEXT NOT NULL DEFAULT 'menu',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS testes_internet_local_idx ON testes_internet (location_id, created_at DESC);
CREATE INDEX IF NOT EXISTS testes_internet_data_idx ON testes_internet (created_at DESC);
CREATE TABLE IF NOT EXISTS sefaz_checagens (
    id         BIGSERIAL PRIMARY KEY,
    alvo       TEXT NOT NULL,
    situacao   TEXT NOT NULL,
    ms         INTEGER,
    detalhe    JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sefaz_checagens_idx ON sefaz_checagens (alvo, created_at DESC);

-- (09/12/2026) Teste de internet: a conexão do aparelho. Só vale a rede do posto (Wi-Fi ou cabo); nos dados móveis
--   (4G/5G) o teste fica gravado como desconsiderado e não entra na média.
--   conexao: wifi | cabo | movel; conexao_como: detectado (o navegador disse) | informado (a pessoa marcou)
ALTER TABLE testes_internet ADD COLUMN IF NOT EXISTS conexao TEXT;
ALTER TABLE testes_internet ADD COLUMN IF NOT EXISTS conexao_como TEXT;
ALTER TABLE testes_internet ADD COLUMN IF NOT EXISTS desconsiderado BOOLEAN NOT NULL DEFAULT false;

-- (09/12/2026) Teste de internet: é a rede do posto? locais_rede guarda a rede conhecida de cada posto (IP público e
--   operadora: ASN e nome, do Registro.br), aprendida no primeiro teste no Wi-Fi ou no cabo de quem é do posto;
--   a TI confirma ou esquece. O IP fica só aqui (dado da empresa). Em cada teste fica o resultado e o nome da operadora:
--   rede_resultado: confirmada | mesma_operadora (IP dinâmico, conta) | diferente (não conta) | aprendida | sem_referencia | nao_verificada
CREATE TABLE IF NOT EXISTS locais_rede (
    id             BIGSERIAL PRIMARY KEY,
    location_id    BIGINT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    ip             TEXT NOT NULL,
    asn            INTEGER,
    provedor       TEXT,
    primeiro_visto TIMESTAMPTZ NOT NULL DEFAULT now(),
    ultimo_visto   TIMESTAMPTZ NOT NULL DEFAULT now(),
    testes         INTEGER NOT NULL DEFAULT 1,
    confirmado_ti  BOOLEAN NOT NULL DEFAULT false,
    confirmado_por BIGINT REFERENCES users(id) ON DELETE SET NULL,
    confirmado_em  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS locais_rede_loc_idx ON locais_rede (location_id);
ALTER TABLE testes_internet ADD COLUMN IF NOT EXISTS rede_resultado TEXT;
ALTER TABLE testes_internet ADD COLUMN IF NOT EXISTS provedor TEXT;

-- (09/12/2026) Teste de internet: a equipe da ORCIM corrige a conexão e o aparelho de um teste (ou exclui o teste).
--   aparelho: celular | notebook | pc | computador (PC ou notebook, sem saber qual); conexao_como ganha 'corrigido'
ALTER TABLE testes_internet ADD COLUMN IF NOT EXISTS editado_por BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE testes_internet ADD COLUMN IF NOT EXISTS editado_em TIMESTAMPTZ;

-- (09/12/2026) Teste de 15 minutos: várias rodadas curtas (30, uma a cada 30 s) juntas num lote. No histórico aparece
--   uma linha de resumo (média, mínimo, máximo e quedas) que abre e mostra as rodadas. status: rodando | concluido |
--   interrompido (a janela fechou no meio: a tela mostra como interrompido quando passa 3 min sem rodada nova).
CREATE TABLE IF NOT EXISTS testes_internet_lotes (
    id                 BIGSERIAL PRIMARY KEY,
    user_id            BIGINT REFERENCES users(id) ON DELETE SET NULL,
    entity_id          BIGINT REFERENCES entities(id) ON DELETE SET NULL,
    location_id        BIGINT REFERENCES locations(id) ON DELETE SET NULL,
    rodadas_planejadas INTEGER NOT NULL DEFAULT 30,
    aparelho           TEXT,
    conexao            TEXT,
    conexao_como       TEXT,
    rede_resultado     TEXT,
    provedor           TEXT,
    desconsiderado     BOOLEAN NOT NULL DEFAULT false,
    origem             TEXT NOT NULL DEFAULT 'menu',
    status             TEXT NOT NULL DEFAULT 'rodando',
    editado_por        BIGINT REFERENCES users(id) ON DELETE SET NULL,
    editado_em         TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    concluido_em       TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS testes_internet_lotes_local_idx ON testes_internet_lotes (location_id, created_at DESC);
ALTER TABLE testes_internet ADD COLUMN IF NOT EXISTS lote_id BIGINT REFERENCES testes_internet_lotes(id) ON DELETE CASCADE;
ALTER TABLE testes_internet ADD COLUMN IF NOT EXISTS falhou BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS testes_internet_lote_idx ON testes_internet (lote_id);

-- =====================================================================
-- PESSOAS DO SETOR (09/12/2026): a conta de setor (perfil Usuário ligado a um local, que não é a conta do próprio posto,
--   ex.: Escritório Central, Segurança do trabalho) é usada por várias pessoas que não têm login. Os nomes delas ficam
--   aqui: entram no cadastro do usuário, sozinhos quando alguém abre chamado pela conta do setor ("quem está pedindo"),
--   e no inventário o item pode ficar com uma pessoa do setor (assets.responsible_user_id = a conta do setor e
--   assets.dono_nome = a pessoa: "Kelvyn · Segurança do trabalho").
-- =====================================================================
CREATE TABLE IF NOT EXISTS setor_pessoas (
    id            BIGSERIAL PRIMARY KEY,
    setor_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    nome          TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS setor_pessoas_nome_uni ON setor_pessoas (setor_user_id, lower(nome));

-- (09/12/2026) A pessoa do setor pode ter login próprio (Usuário ou Gestor): setor_pessoas.user_id liga o nome à conta.
--   Essa conta é de uma pessoa, não de um setor (fica fora da regra "perfil Usuário ligado ao local").
ALTER TABLE setor_pessoas ADD COLUMN IF NOT EXISTS user_id BIGINT REFERENCES users(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS setor_pessoas_user_uni ON setor_pessoas (user_id) WHERE user_id IS NOT NULL;

-- (09/12/2026) Chamado excluído: o número nunca volta a ser usado. Fica só o registro mínimo (o número, a empresa, quem
--   excluiu e quando, sem o conteúdo) para quem abrir "#número" ver que ele foi excluído. E o contador nunca fica abaixo
--   do maior número já excluído (antes, excluir o último chamado devolvia o número).
CREATE TABLE IF NOT EXISTS tickets_excluidos (
    id           BIGINT PRIMARY KEY,
    entity_id    BIGINT REFERENCES entities(id) ON DELETE SET NULL,
    excluido_por BIGINT REFERENCES users(id) ON DELETE SET NULL,
    excluido_em  TIMESTAMPTZ NOT NULL DEFAULT now()
);
DO $excluidos$
BEGIN
  IF EXISTS (SELECT 1 FROM tickets_excluidos) THEN
    PERFORM setval('tickets_id_seq', GREATEST((SELECT last_value FROM tickets_id_seq), (SELECT max(id) FROM tickets_excluidos)), true);
  END IF;
END $excluidos$;

-- (10/12/2026) CONTA DE SETOR EXPLÍCITA: users.conta_setor. O "Novo setor" (Localizações) marca; vincular a pessoa a um
--   setor desmarca; Cadastros > Usuários tem a caixinha. Na primeira vez, marca as contas que o sistema já tratava como
--   setor (perfil Usuário ligado a um local, fora a conta do posto e fora as pessoas de setor com login).
ALTER TABLE users ADD COLUMN IF NOT EXISTS conta_setor BOOLEAN NOT NULL DEFAULT false;
-- (14/12/2026) quando a pessoa conferiu o e-mail e o WhatsApp da própria conta (Minha conta ou a janela do primeiro acesso)
ALTER TABLE users ADD COLUMN IF NOT EXISTS dados_conferidos_em TIMESTAMPTZ;
DO $marco$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'conta_setor_inicial') THEN
    UPDATE users u SET conta_setor = true
     WHERE u.role = 'client' AND COALESCE(u.client_level, 1) <> 2 AND u.location_id IS NOT NULL
       AND u.name <> COALESCE((SELECT l.name FROM locations l WHERE l.id = u.location_id), '')
       AND NOT EXISTS (SELECT 1 FROM setor_pessoas sp WHERE sp.user_id = u.id);
    INSERT INTO schema_marcos (nome) VALUES ('conta_setor_inicial');
  END IF;
END $marco$;

-- (10/12/2026) Manutenção sem saber a etiqueta: o chamado abre com o equipamento pendente (asset_pendente) e
--   manut_pendente; quando o técnico marca o equipamento no chamado, a manutenção abre (com o reserva, se pediram).
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS manut_pendente BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS manut_pendente_reserva BOOLEAN NOT NULL DEFAULT false;

-- (10/12/2026) Notebook para colaborador novo: o nome completo e o WhatsApp (DDD + 9 dígitos) de quem vai receber,
--   para a ORCIM falar direto com ele (entrega e acessos).
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS novo_colab_nome TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS novo_colab_whatsapp TEXT;

-- (10/12/2026) Rota: itens de pedido que vão sem passar pelo Estoque da ORCIM (ainda Pedido ou aguardando chegar):
--   ficam desmarcados por padrão no "O que levar"; os marcados ficam aqui e, ao iniciar a rota, vão "a caminho do local".
ALTER TABLE route_plans ADD COLUMN IF NOT EXISTS itens_dentro BIGINT[] NOT NULL DEFAULT '{}';

-- (14/12/2026) Rotas: os setores atendidos (contas de setor, users.conta_setor). O local de cada setor entra na rota.
ALTER TABLE route_plans ADD COLUMN IF NOT EXISTS setores BIGINT[] NOT NULL DEFAULT '{}';

-- (14/12/2026) Teste de internet pedido pela ORCIM: a equipe vê quem está com o sistema aberto e manda testar a internet
--   do navegador da pessoa. O teste fica no histórico como origem 'orcim', com quem pediu.
ALTER TABLE testes_internet ADD COLUMN IF NOT EXISTS pedido_por BIGINT REFERENCES users(id) ON DELETE SET NULL;

-- (14/12/2026) Recebido na ORCIM: cada unidade pode ter o preço dela (comprou 2 monitores por valores diferentes).
--   Com preco_proprio, a troca de etapa do pedido não regrava o preço da unidade com o preço da linha.
ALTER TABLE assets ADD COLUMN IF NOT EXISTS preco_proprio BOOLEAN NOT NULL DEFAULT false;

-- (14/12/2026) AVALIAÇÕES DO CHAMADO: uma linha por avaliação, para o chamado reaberto e resolvido de novo ter as duas (ou mais).
--   tipo 'equipe': a nota (0 a 5, com o checklist) que a TI dá a quem pediu ao resolver; 'sgo': a nota (1 a 5) do gerente pelo SGO.
--   ciclo: 1ª resolução, 2ª (depois de reaberto)... As colunas do chamado (requester_rating, avaliacao_nota) seguem com a última.
--   Os relatórios (Causas e notas, Relatórios em PDF, a média de quem pediu) contam todas as linhas.
CREATE TABLE IF NOT EXISTS ticket_avaliacoes (
    id           BIGSERIAL PRIMARY KEY,
    ticket_id    BIGINT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    tipo         TEXT NOT NULL CHECK (tipo IN ('equipe', 'sgo')),
    ciclo        INTEGER NOT NULL DEFAULT 1,
    nota         SMALLINT CHECK (nota BETWEEN 0 AND 5),
    comentario   TEXT,
    criterios    JSONB,
    por          BIGINT REFERENCES users(id) ON DELETE SET NULL,
    autor_nome   TEXT,
    reabriu      BOOLEAN NOT NULL DEFAULT false,
    em           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ticket_avaliacoes_ticket ON ticket_avaliacoes(ticket_id, em);
CREATE INDEX IF NOT EXISTS idx_ticket_avaliacoes_em ON ticket_avaliacoes(tipo, em);
-- na primeira vez: as notas que já estavam nos chamados viram a 1ª avaliação de cada um
DO $avaliacoes$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'ticket_avaliacoes_inicial') THEN
    INSERT INTO ticket_avaliacoes (ticket_id, tipo, ciclo, nota, comentario, criterios, por, em)
      SELECT id, 'equipe', 1, requester_rating, requester_rating_comment, requester_rating_criteria, resolved_by_id, COALESCE(resolved_at, closed_at, updated_at)
        FROM tickets WHERE requester_rating IS NOT NULL;
    INSERT INTO ticket_avaliacoes (ticket_id, tipo, ciclo, nota, comentario, em)
      SELECT id, 'sgo', 1, avaliacao_nota, avaliacao_comentario, COALESCE(avaliado_em, closed_at, updated_at)
        FROM tickets WHERE avaliacao_nota IS NOT NULL;
    INSERT INTO schema_marcos (nome) VALUES ('ticket_avaliacoes_inicial');
  END IF;
END $avaliacoes$;
-- =====================================================================
-- Painel de UX (16/12/2026): cliques, visitas (tempo em cada tela) e erros que aparecem para as pessoas.
--   Anônimo: só o tipo de perfil e se é celular ou computador; nada do que se digita. Fica sem prazo (o admin mestre apaga no painel).
--   camada: 'tela' (ponto na página), 'fixo' (menu e barras que não rolam: ponto na janela) ou 'janela' (pop-up: fora do mapa)
-- =====================================================================
CREATE TABLE IF NOT EXISTS ux_eventos (
    id          BIGSERIAL PRIMARY KEY,
    criado_em   TIMESTAMPTZ NOT NULL DEFAULT now(),
    tipo        TEXT NOT NULL CHECK (tipo IN ('clique','visita','erro')),
    rota        TEXT NOT NULL,
    caminho     TEXT,
    perfil      TEXT,
    dispositivo TEXT,
    vw          INTEGER,
    vh          INTEGER,
    dh          INTEGER,
    x           INTEGER,
    y           INTEGER,
    camada      TEXT NOT NULL DEFAULT 'tela' CHECK (camada IN ('tela','fixo','janela')),
    alvo        TEXT,
    rotulo      TEXT,
    morto       BOOLEAN NOT NULL DEFAULT false,
    raiva       BOOLEAN NOT NULL DEFAULT false,
    ms          INTEGER,
    detalhe     TEXT
);
CREATE INDEX IF NOT EXISTS idx_ux_eventos_rota ON ux_eventos (rota, criado_em);
CREATE INDEX IF NOT EXISTS idx_ux_eventos_criado ON ux_eventos (criado_em);
-- (16/12/2026) o zoom do navegador (0,8 = 80%) e a guarda sem prazo (a equipe exporta e o admin mestre apaga no painel)
ALTER TABLE ux_eventos ADD COLUMN IF NOT EXISTS zoom REAL;

-- =====================================================================
-- LED/TV (17/12/2026, marco categoria_led_tv): TV, monitor de propaganda e painéis de LED (preços dos combustíveis,
--   letreiro). Categoria simples nova, antes de "Outros", apontando para Hardware > LED / TV, com "Pedido de materiais"
--   (controle, cabo, suporte) e "Manutenção" ligados. O administrador muda o texto, a ordem e as chaves em
--   Cadastros > Categorias. Só entra se ainda não existir uma categoria com o mesmo nome.
-- =====================================================================
DO $marco$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'categoria_led_tv') THEN
    INSERT INTO categories (name, icon, description, examples, sort_order, kind, maps_to_id, active, extras)
    SELECT 'LED/TV', '📺',
           'TV, monitor de propaganda ou painel de LED (preços, letreiro) sem imagem, com defeito ou para trocar o que aparece.',
           'TV sem imagem ou sem som; painel de LED dos preços apagado ou com números falhando; letreiro de LED queimado; controle remoto não funciona; trocar o vídeo ou a imagem da TV',
           13, 'simple', chama_ensure_category(ARRAY['Hardware', 'LED / TV']), TRUE,
           jsonb_build_object('materiais', true, 'manutencao', true)
    WHERE NOT EXISTS (SELECT 1 FROM categories c WHERE c.kind = 'simple' AND lower(c.name) = lower('LED/TV'));
    INSERT INTO schema_marcos (nome) VALUES ('categoria_led_tv');
  END IF;
END $marco$;

-- =====================================================================
-- Solicitar fechamento (17/12/2026): alguém da equipe da ORCIM pede o fechamento do chamado, com o motivo (ex.: já
--   resolvido). O chamado continua aberto para o técnico responsável, que recebe o aviso e fecha (ou não). Ao resolver,
--   fechar ou cancelar, o pedido sai sozinho (o gatilho abaixo); o que aconteceu fica no Histórico do chamado.
-- =====================================================================
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS fechamento_pedido_por BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS fechamento_pedido_em TIMESTAMPTZ;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS fechamento_motivo TEXT;
CREATE OR REPLACE FUNCTION chama_limpa_fechamento_pedido() RETURNS trigger AS $fp$
BEGIN
  IF NEW.status IN (5, 6, 7) AND NEW.fechamento_pedido_em IS NOT NULL THEN
    NEW.fechamento_pedido_por := NULL; NEW.fechamento_pedido_em := NULL; NEW.fechamento_motivo := NULL;
  END IF;
  RETURN NEW;
END $fp$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_limpa_fechamento_pedido ON tickets;
CREATE TRIGGER trg_limpa_fechamento_pedido BEFORE UPDATE OF status ON tickets FOR EACH ROW EXECUTE FUNCTION chama_limpa_fechamento_pedido();

-- =====================================================================
-- Integração com o sistema de T.I. do Grupo Beija-flor (17/12/2026): inventário e compras, só leitura
--   Rotas /api/publico/ti (server/routes/publicoTi.js) com a chave da origem "ti" (Cadastros > Integração SGO).
--   O outro sistema busca só o que mudou desde a última leitura: assets.updated_at e ticket_materials.updated_at
--   passam a ser marcados pelo banco a cada mudança (antes vários UPDATE de assets não mexiam no updated_at).
-- =====================================================================
DO $ti$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'integracao_chaves_origem_check'
             AND pg_get_constraintdef(oid) NOT LIKE '%''ti''%') THEN
    ALTER TABLE integracao_chaves DROP CONSTRAINT integracao_chaves_origem_check;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'integracao_chaves_origem_check') THEN
    ALTER TABLE integracao_chaves ADD CONSTRAINT integracao_chaves_origem_check CHECK (origem IN ('sgo_postos','sgo_restaurantes','ti'));
  END IF;
END $ti$;
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
DROP TRIGGER IF EXISTS trg_ticket_materials_touch ON ticket_materials;
CREATE TRIGGER trg_ticket_materials_touch BEFORE UPDATE ON ticket_materials FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
DROP TRIGGER IF EXISTS trg_assets_touch ON assets;
CREATE TRIGGER trg_assets_touch BEFORE UPDATE ON assets FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE INDEX IF NOT EXISTS idx_assets_updated ON assets(updated_at, id);
CREATE INDEX IF NOT EXISTS idx_ticket_materials_updated ON ticket_materials(updated_at, id);
-- leitura por data das manutenções, movimentações e histórico (o sistema de T.I. busca só o que é novo)
CREATE INDEX IF NOT EXISTS idx_asset_history_created ON asset_history(created_at, id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_created ON stock_movements(created_at, id);

-- =====================================================================
-- Ocorrências (21/12/2026): o registro do que deu errado num local — onde, quando, a causa (as mesmas causas do
--   encerramento do chamado), quem causou (nome e cargo; obrigatório nas causas de pessoa: erro do usuário, acidente,
--   mau uso), o que aconteceu, o que foi feito e se atrapalhou a operação. Pode ficar ligada a um chamado.
--   Toda finalização do chamado pelo técnico registra (ou atualiza) a ocorrência do chamado (origem 'fechamento');
--   a equipe da ORCIM também registra pelo menu Ocorrências (origem 'manual'), com ou sem chamado.
-- =====================================================================
CREATE TABLE IF NOT EXISTS ocorrencias (
    id            BIGSERIAL PRIMARY KEY,
    ticket_id     BIGINT REFERENCES tickets(id) ON DELETE SET NULL,
    entity_id     BIGINT REFERENCES entities(id) ON DELETE SET NULL,
    location_id   BIGINT REFERENCES locations(id) ON DELETE SET NULL,
    ocorrido_em   TIMESTAMPTZ NOT NULL DEFAULT now(),
    causa_id      BIGINT REFERENCES resolution_causes(id) ON DELETE SET NULL,
    pessoa_nome   TEXT,
    pessoa_cargo  TEXT,
    descricao     TEXT NOT NULL,
    providencia   TEXT,
    gravidade     TEXT NOT NULL DEFAULT 'prejudicou' CHECK (gravidade IN ('nenhuma', 'prejudicou', 'parou')),
    origem        TEXT NOT NULL DEFAULT 'manual' CHECK (origem IN ('manual', 'fechamento')),
    criado_por    BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    alterado_por  BIGINT REFERENCES users(id) ON DELETE SET NULL,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ocorrencias_ticket ON ocorrencias(ticket_id);
CREATE INDEX IF NOT EXISTS idx_ocorrencias_quando ON ocorrencias(ocorrido_em DESC, id DESC);
DROP TRIGGER IF EXISTS trg_ocorrencias_touch ON ocorrencias;
CREATE TRIGGER trg_ocorrencias_touch BEFORE UPDATE ON ocorrencias FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
-- as causas que envolvem uma pessoa pedem o nome de quem causou
ALTER TABLE resolution_causes ADD COLUMN IF NOT EXISTS envolve_pessoa BOOLEAN NOT NULL DEFAULT FALSE;
DO $marco$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'causas_envolvem_pessoa') THEN
    UPDATE resolution_causes SET envolve_pessoa = TRUE WHERE name IN ('Erro do usuário', 'Acidente', 'Mau uso / negligência');
    INSERT INTO schema_marcos (nome) VALUES ('causas_envolvem_pessoa');
  END IF;
END $marco$;

-- (21/12/2026) "Sem problema / aberto por engano" vira duas causas: "Sem problema" e "Aberto por engano" (as duas sem problema
--   para consertar: só a causa é obrigatória). Os chamados que já usaram a antiga ficam em "Sem problema". Uma vez só.
DO $marco$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'causa_neutra_separada') THEN
    UPDATE resolution_causes rc SET name = 'Sem problema',
           description = 'Não havia nada para consertar: o problema já tinha sumido ou estava tudo funcionando.'
     WHERE rc.name = 'Sem problema / aberto por engano'
       AND NOT EXISTS (SELECT 1 FROM resolution_causes x WHERE x.name = 'Sem problema' AND COALESCE(x.profile_id, 0) = COALESCE(rc.profile_id, 0));
    INSERT INTO resolution_causes (name, description, sort_order, active, neutral, profile_id)
    SELECT 'Aberto por engano', 'Chamado aberto sem querer, repetido (duplicado) ou que não era com a T.I.', rc.sort_order, rc.active, TRUE, rc.profile_id
      FROM resolution_causes rc
     WHERE rc.name = 'Sem problema' AND rc.neutral
       AND NOT EXISTS (SELECT 1 FROM resolution_causes x WHERE x.name = 'Aberto por engano' AND COALESCE(x.profile_id, 0) = COALESCE(rc.profile_id, 0));
    INSERT INTO schema_marcos (nome) VALUES ('causa_neutra_separada');
  END IF;
END $marco$;

-- (21/12/2026) Ocorrência: a hora de quando aconteceu é opcional (sem hora, guarda o meio-dia do dia e mostra só a data)
ALTER TABLE ocorrencias ADD COLUMN IF NOT EXISTS hora_informada BOOLEAN NOT NULL DEFAULT TRUE;

-- (21/12/2026) Causas em grupos: sem_problema (não havia problema), pedido (pedido ou serviço, sem falha), pessoa (causado por
--   uma pessoa), falha (falha técnica) e outro. "Solicitação / serviço planejado" vira "Pedido de material ou equipamento" e
--   nascem "Instalação ou configuração", "Manutenção preventiva" e "Dúvida ou orientação". O grupo decide as regras: sem
--   problema = só a causa é obrigatória; pessoa = aparece "Quem causou?". Uma vez só.
ALTER TABLE resolution_causes ADD COLUMN IF NOT EXISTS grupo TEXT;
DO $marco$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'causas_em_grupos') THEN
    UPDATE resolution_causes rc SET name = 'Pedido de material ou equipamento',
           description = 'Peça, periférico, equipamento novo ou reposição. Não houve falha.'
     WHERE rc.name = 'Solicitação / serviço planejado'
       AND NOT EXISTS (SELECT 1 FROM resolution_causes x WHERE x.name = 'Pedido de material ou equipamento' AND COALESCE(x.profile_id, 0) = COALESCE(rc.profile_id, 0));
    INSERT INTO resolution_causes (name, description, sort_order, active, neutral, envolve_pessoa, profile_id, grupo)
    SELECT v.nome, v.descr, 0, TRUE, FALSE, FALSE, p.profile_id, 'pedido'
      FROM (VALUES
        ('Instalação ou configuração', 'Instalar programa, criar acesso ou conta, configurar impressora, mudar equipamento de lugar. Não houve falha.'),
        ('Manutenção preventiva', 'Limpeza, troca ou revisão planejada, antes de dar problema.'),
        ('Dúvida ou orientação', 'A pessoa precisava de ajuda para usar um programa ou equipamento. Não houve falha.')) v(nome, descr)
      CROSS JOIN (SELECT DISTINCT profile_id FROM resolution_causes) p
     WHERE NOT EXISTS (SELECT 1 FROM resolution_causes x WHERE x.name = v.nome AND COALESCE(x.profile_id, 0) = COALESCE(p.profile_id, 0));
    UPDATE resolution_causes rc SET grupo = o.grupo, sort_order = o.ordem
      FROM (VALUES ('Sem problema', 'sem_problema', 0), ('Aberto por engano', 'sem_problema', 1),
                   ('Pedido de material ou equipamento', 'pedido', 2), ('Instalação ou configuração', 'pedido', 3),
                   ('Manutenção preventiva', 'pedido', 4), ('Dúvida ou orientação', 'pedido', 5),
                   ('Erro do usuário', 'pessoa', 6), ('Acidente', 'pessoa', 7), ('Mau uso / negligência', 'pessoa', 8),
                   ('Falha do equipamento', 'falha', 9), ('Falha de software / sistema', 'falha', 10), ('Problema de rede / internet', 'falha', 11),
                   ('Problema elétrico', 'falha', 12), ('Fornecedor externo', 'falha', 13), ('Causa não identificada', 'outro', 14)) o(nome, grupo, ordem)
     WHERE rc.name = o.nome;
    UPDATE resolution_causes SET grupo = CASE WHEN neutral THEN 'sem_problema' WHEN envolve_pessoa THEN 'pessoa' ELSE 'outro' END WHERE grupo IS NULL;
    INSERT INTO schema_marcos (nome) VALUES ('causas_em_grupos');
  END IF;
END $marco$;

-- =====================================================================
-- (22/12/2026) O prazo (SLA) para durante a pausa: esperar peça, fornecedor ou o usuário não conta como atraso da TI.
--   prazo_parado_em = desde quando o relógio está parado. Ao sair da pausa (por qualquer caminho: botão, data marcada,
--   encerramento, SGO) o banco empurra o prazo pelo tempo parado e registra no Histórico. Quem mudar o prazo no meio
--   da pausa vale: só o tempo parado depois da mudança é somado.
-- =====================================================================
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS prazo_parado_em TIMESTAMPTZ;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS prazo_inicio TIMESTAMPTZ; -- desde quando conta o prazo automático (ver services/prazo.js)
UPDATE tickets SET prazo_parado_em = COALESCE(paused_at, now()) WHERE status = 4 AND prazo_parado_em IS NULL;
CREATE OR REPLACE FUNCTION chama_prazo_na_pausa() RETURNS trigger AS $pp$
DECLARE iso CONSTANT TEXT := 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';
BEGIN
  IF NEW.status = 4 AND (OLD.status <> 4 OR NEW.due_at IS DISTINCT FROM OLD.due_at) THEN
    NEW.prazo_parado_em := now();
  ELSIF OLD.status = 4 AND NEW.status <> 4 THEN
    IF OLD.prazo_parado_em IS NOT NULL AND OLD.due_at IS NOT NULL AND NEW.due_at IS NOT DISTINCT FROM OLD.due_at
       AND NEW.status <> 7 AND now() - OLD.prazo_parado_em >= interval '1 minute' THEN
      NEW.due_at := OLD.due_at + (now() - OLD.prazo_parado_em);
      IF NEW.prazo_inicio IS NOT NULL THEN NEW.prazo_inicio := NEW.prazo_inicio + (now() - OLD.prazo_parado_em); END IF;
      INSERT INTO ticket_history (ticket_id, user_id, action, old_value, new_value)
      VALUES (NEW.id, NULL, 'prazo_pausa', to_char(OLD.due_at AT TIME ZONE 'UTC', iso), to_char(NEW.due_at AT TIME ZONE 'UTC', iso));
    END IF;
    NEW.prazo_parado_em := NULL;
  END IF;
  RETURN NEW;
END $pp$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_prazo_na_pausa ON tickets;
CREATE TRIGGER trg_prazo_na_pausa BEFORE UPDATE OF status, due_at ON tickets FOR EACH ROW EXECUTE FUNCTION chama_prazo_na_pausa();

-- =====================================================================
-- (22/12/2026) Lean, pacote 2: prazo conforme a urgência, técnico responsável por local e manutenção programada que
--   abre o chamado sozinha.
-- =====================================================================
ALTER TABLE impact_levels ADD COLUMN IF NOT EXISTS sla_horas INTEGER CHECK (sla_horas BETWEEN 1 AND 8760);
DO $marco$
BEGIN
  -- os prazos combinados, uma vez só (depois vale o que a equipe puser em Categorias > Urgência)
  IF NOT EXISTS (SELECT 1 FROM schema_marcos WHERE nome = 'prazo_por_urgencia') THEN
    UPDATE impact_levels SET sla_horas = CASE name WHEN 'Operação parada' THEN 4 WHEN 'Parada iminente' THEN 24
                                                   WHEN 'Operação prejudicada' THEN 48 WHEN 'Requisição' THEN 72 END
     WHERE sla_horas IS NULL AND name IN ('Operação parada', 'Parada iminente', 'Operação prejudicada', 'Requisição');
    INSERT INTO schema_marcos (nome) VALUES ('prazo_por_urgencia');
  END IF;
END $marco$;
ALTER TABLE locations ADD COLUMN IF NOT EXISTS tecnico_id BIGINT REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_locations_tecnico ON locations(tecnico_id);
-- a preventiva (assets.next_maintenance_date) que abriu esta manutenção: ao terminar, a data sai do item
ALTER TABLE manutencoes ADD COLUMN IF NOT EXISTS programada_para DATE;
-- a chave precisa existir: ausente conta como desligada (settingsStore)
INSERT INTO settings (key, value) VALUES ('manutencao.abrir_chamado', 'true') ON CONFLICT (key) DO NOTHING;

-- =====================================================================
-- (22/12/2026) Inventário com chave de ligar e desligar, e a versão do banco anotada no próprio banco.
-- =====================================================================
-- só o Administrador Mestre liga e desliga em Configurações. Os dados do inventário não mudam.
--   (23/12/2026) o inventário voltou: num banco que ainda não tem a chave, começa ligado
INSERT INTO settings (key, value) VALUES ('inventario.enabled', 'true') ON CONFLICT (key) DO NOTHING;
-- item entregue com o inventário desligado: não virou item lá (a lista aparece em Configurações)
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS fora_inventario BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_ticket_materials_fora ON ticket_materials(id) WHERE fora_inventario;
-- as versões por que este banco passou (gravadas pelo npm run init; ver server/bancoVersao.js)
CREATE TABLE IF NOT EXISTS banco_versoes (
  id BIGSERIAL PRIMARY KEY,
  numero INTEGER NOT NULL,
  impressao TEXT NOT NULL,
  sistema TEXT,
  nota TEXT,
  aplicada_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =====================================================================
-- (23/12/2026) Comprovante da entrega: fotos do item, etiqueta lida pela câmera ou digitada, quem recebeu e a rubrica.
--   Fica na ficha do item; o que não tem ficha (consumível ou inventário desligado) fica no pedido e nos anexos do chamado.
-- =====================================================================
CREATE TABLE IF NOT EXISTS entregas (
  id                 BIGSERIAL PRIMARY KEY,
  ticket_id          BIGINT REFERENCES tickets(id) ON DELETE SET NULL,
  ticket_material_id BIGINT REFERENCES ticket_materials(id) ON DELETE SET NULL,
  entity_id          BIGINT REFERENCES entities(id) ON DELETE SET NULL,
  location_id        BIGINT REFERENCES locations(id) ON DELETE SET NULL,
  item_nome          TEXT NOT NULL,
  quantity           INTEGER NOT NULL DEFAULT 1,
  recebeu_nome       TEXT,
  recebeu_cargo      TEXT,
  recebeu_telefone   TEXT,          -- só os números, com DDD
  assinatura         TEXT,          -- nome do arquivo em uploads/entregas (várias entregas da mesma visita podem usar o mesmo)
  entregue_por       BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_entregas_material ON entregas(ticket_material_id);
CREATE INDEX IF NOT EXISTS idx_entregas_local ON entregas(location_id, created_at DESC);
CREATE TABLE IF NOT EXISTS entrega_itens (
  entrega_id     BIGINT NOT NULL REFERENCES entregas(id) ON DELETE CASCADE,
  asset_id       BIGINT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  etiqueta       TEXT,
  etiqueta_como  TEXT CHECK (etiqueta_como IN ('camera', 'digitada')),
  PRIMARY KEY (entrega_id, asset_id)
);
CREATE INDEX IF NOT EXISTS idx_entrega_itens_asset ON entrega_itens(asset_id);
ALTER TABLE ticket_materials ADD COLUMN IF NOT EXISTS entrega_id BIGINT REFERENCES entregas(id) ON DELETE SET NULL;
ALTER TABLE asset_photos ADD COLUMN IF NOT EXISTS entrega_id BIGINT REFERENCES entregas(id) ON DELETE SET NULL;
ALTER TABLE ticket_attachments ADD COLUMN IF NOT EXISTS entrega_id BIGINT REFERENCES entregas(id) ON DELETE SET NULL;

-- =====================================================================
-- (23/12/2026) Categoria Entregas: a entrega também sem chamado, com código de verificação (SHA-256) e relatório.
--   itens: o que foi entregue, como estava escrito na hora [{ nome, qtd, un, etiqueta, como, asset_id }]
--   empresa_nome, local_nome, entregue_por_nome, pedido_num: os nomes daquele dia (entram na conta do código)
--   hash: o código; hash_texto: o texto que deu origem a ele (ver server/services/entregaSelo.js)
--   valor: posto à mão pelo Administrador Mestre (vazio = o preço do pedido ou dos itens). Fora do código.
--   anulada_em: entrega registrada por engano. Continua na lista, riscada, e sai das contas do relatório.
-- =====================================================================
ALTER TABLE entregas ADD COLUMN IF NOT EXISTS itens JSONB;
ALTER TABLE entregas ADD COLUMN IF NOT EXISTS empresa_nome TEXT;
ALTER TABLE entregas ADD COLUMN IF NOT EXISTS local_nome TEXT;
ALTER TABLE entregas ADD COLUMN IF NOT EXISTS entregue_por_nome TEXT;
ALTER TABLE entregas ADD COLUMN IF NOT EXISTS pedido_num TEXT;
ALTER TABLE entregas ADD COLUMN IF NOT EXISTS observacao TEXT;
ALTER TABLE entregas ADD COLUMN IF NOT EXISTS hash TEXT;
ALTER TABLE entregas ADD COLUMN IF NOT EXISTS hash_texto TEXT;
ALTER TABLE entregas ADD COLUMN IF NOT EXISTS valor NUMERIC(12,2);
ALTER TABLE entregas ADD COLUMN IF NOT EXISTS anulada_em TIMESTAMPTZ;
ALTER TABLE entregas ADD COLUMN IF NOT EXISTS anulada_por BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE entregas ADD COLUMN IF NOT EXISTS anulada_motivo TEXT;
CREATE INDEX IF NOT EXISTS idx_entregas_hash ON entregas(hash text_pattern_ops);
CREATE INDEX IF NOT EXISTS idx_entregas_quando ON entregas(created_at DESC);
-- fotos do que não tem ficha no inventário nem chamado (as outras ficam em asset_photos e ticket_attachments)
CREATE TABLE IF NOT EXISTS entrega_fotos (
  id            BIGSERIAL PRIMARY KEY,
  entrega_id    BIGINT NOT NULL REFERENCES entregas(id) ON DELETE CASCADE,
  item          INTEGER NOT NULL DEFAULT 0,   -- a posição do item em entregas.itens
  file_name     TEXT NOT NULL,
  storage_path  TEXT NOT NULL,
  mime_type     TEXT,
  file_size     BIGINT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_entrega_fotos_entrega ON entrega_fotos(entrega_id);
