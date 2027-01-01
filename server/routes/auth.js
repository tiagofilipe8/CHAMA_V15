const express = require('express');
const bcrypt = require('bcryptjs');
const { query } = require('../db');
const { signToken, publicUser, requireAuth, USER_SELECT, ehContaPessoal } = require('../middleware/auth');

const router = express.Router();

router.post('/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(422).json({ error: 'Informe usuário e senha.' });
  }
  try {
    const { rows } = await query(
      `${USER_SELECT} WHERE u.username = $1`, [String(username).trim()]);
    const user = rows[0];
    if (!user || !(await bcrypt.compare(String(password), user.password_hash))) {
      return res.status(401).json({ error: 'Usuário ou senha inválidos.' });
    }
    if (!user.active) {
      return res.status(403).json({ error: 'Usuário inativo. Contate o administrador.' });
    }
    await query(`UPDATE users SET last_login = now() WHERE id = $1`, [user.id]);
    const token = signToken(user);
    res.json({ token, user: publicUser(user) });
  } catch (err) {
    res.status(500).json({ error: 'Erro ao autenticar.', details: err.message });
  }
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

// (14/12/2026) Minha conta: a pessoa muda o próprio e-mail e WhatsApp. Só na conta de uma pessoa: a conta do local e a
//   do setor são usadas por várias pessoas (quem muda é o administrador). "conferido" guarda que ela conferiu os dados
//   (a janela do primeiro acesso não aparece mais).
router.patch('/me', requireAuth, async (req, res) => {
  const u = req.user;
  if (!ehContaPessoal(u)) {
    return res.status(403).json({ error: 'Esta conta é usada por mais de uma pessoa (conta do local ou do setor). O e-mail e o telefone dela são mudados pelo administrador.' });
  }
  const b = req.body || {};
  const sets = [];
  const params = [u.id];
  const add = (sql, v) => { params.push(v); sets.push(sql.replace('?', `$${params.length}`)); };
  if (b.email !== undefined) {
    const email = String(b.email || '').trim().slice(0, 160);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return res.status(422).json({ error: 'E-mail inválido. Ex.: nome@empresa.com.br' });
    if (email) {
      const outro = await query('SELECT 1 FROM users WHERE lower(email) = lower($1) AND id <> $2', [email, u.id]);
      if (outro.rows.length) return res.status(409).json({ error: 'Este e-mail já está em outra conta.' });
    }
    add('email = ?', email || null);
  }
  if (b.phone !== undefined) {
    const d = String(b.phone || '').replace(/\D/g, '').replace(/^55(?=\d{11}$)/, '');
    if (d && !/^\d{2}9\d{8}$/.test(d)) return res.status(422).json({ error: 'WhatsApp: o DDD e os 9 dígitos do celular, como (31) 98765-4321.' });
    add('phone = ?', d ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : null);
  }
  if (b.conferido) sets.push('dados_conferidos_em = now()');
  if (!sets.length) return res.json({ user: publicUser(u) });
  sets.push('updated_at = now()');
  try {
    await query(`UPDATE users SET ${sets.join(', ')} WHERE id = $1`, params);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Este e-mail já está em outra conta.' });
    return res.status(500).json({ error: 'Erro ao salvar seus dados.', details: err.message });
  }
  const { rows } = await query(`${USER_SELECT} WHERE u.id = $1`, [u.id]);
  res.json({ user: publicUser(rows[0]) });
});

router.post('/password', requireAuth, async (req, res) => {
  const { current_password, new_password } = req.body || {};
  if (!current_password || !new_password) {
    return res.status(422).json({ error: 'Informe a senha atual e a nova senha.' });
  }
  if (String(new_password).length < 6) {
    return res.status(422).json({ error: 'A nova senha deve ter ao menos 6 caracteres.' });
  }
  const ok = await bcrypt.compare(String(current_password), req.user.password_hash);
  if (!ok) return res.status(401).json({ error: 'Senha atual incorreta.' });
  const hash = await bcrypt.hash(String(new_password), 10);
  await query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [hash, req.user.id]);
  res.json({ ok: true });
});

module.exports = router;