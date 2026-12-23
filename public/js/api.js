// ---------------------------------------------------------------
// Conexao (23/12/2026) — a Central parou, está reiniciando ou a rede caiu
//   Antes cada tela mostrava "Failed to fetch". Agora: a leitura tenta de novo sozinha, uma faixa no alto avisa que está
//   sem conexão e, quando volta, a faixa some e a tela que não carregou carrega sozinha.
//   O que é gravação (enviar, salvar) NÃO é repetido, para não mandar duas vezes: a pessoa confere e tenta de novo.
// ---------------------------------------------------------------
const Conexao = {
  LER: 'Sem conexão com a Central. A tela carrega sozinha quando a conexão voltar.',
  GRAVAR: 'Sem conexão com a Central: não deu para confirmar se foi salvo. Confira quando a conexão voltar.',
  fora: false, leituraFalhou: false, saindo: false, relogio: null, desde: 0, recarregouEm: 0,
  // o texto do navegador (em inglês) vira o nosso
  queda: (m) => /^(failed to fetch|load failed|networkerror|fetch failed)/i.test(String(m || '')),
  texto(m) { return this.queda(m) ? this.LER : m; },
  faixa() {
    let f = document.getElementById('ds-conexao');
    if (!f && document.body) { f = document.createElement('div'); f.id = 'ds-conexao'; f.className = 'ds-conexao'; f.setAttribute('role', 'status'); f.setAttribute('aria-live', 'polite'); document.body.appendChild(f); }
    return f;
  },
  caiu() {
    if (this.fora || this.saindo || window.UX_PREVIEW) return;
    this.fora = true; this.desde = Date.now();
    const f = this.faixa(); if (!f) return;
    f.className = 'ds-conexao ver';
    f.innerHTML = `<i class="bi bi-wifi-off" aria-hidden="true"></i><span><b>Sem conexão com a Central.</b> ${navigator.onLine === false ? 'Este aparelho está sem internet.' : 'Ela pode estar reiniciando.'} Tentando de novo…</span><button type="button" class="btn btn-sm">Tentar agora</button>`;
    f.querySelector('button').addEventListener('click', () => this.conferir());
    this.agendar();
  },
  agendar() { clearTimeout(this.relogio); this.relogio = setTimeout(() => this.conferir(), Date.now() - this.desde < 30000 ? 2500 : 8000); },
  // pergunta à Central se ela está no ar (sem login, sem mexer em nada)
  async conferir() {
    try { const r = await fetch('/healthz', { cache: 'no-store' }); if (!r.ok) throw new Error('fora'); this.voltou(); return true; }
    catch { this.caiu(); if (this.fora) this.agendar(); return false; }
  },
  voltou() {
    if (!this.fora) return;
    this.fora = false; clearTimeout(this.relogio);
    const f = this.faixa(); f.className = 'ds-conexao ver ok'; f.innerHTML = '<i class="bi bi-check-circle" aria-hidden="true"></i><span><b>A conexão voltou.</b></span>';
    setTimeout(() => { if (!this.fora) { f.className = 'ds-conexao'; f.innerHTML = ''; } }, 2600);
    // no máximo uma recarga a cada 15 s: um pedido que falha sempre não pode deixar a tela recarregando sem parar
    const recarregar = this.leituraFalhou && Date.now() - this.recarregouEm > 15000; this.leituraFalhou = false; if (recarregar) this.recarregouEm = Date.now();
    document.dispatchEvent(new CustomEvent('conexao:voltou', { detail: { recarregar } }));
  },
  // leitura: tenta mais duas vezes (dá tempo de a Central reiniciar); gravação: uma vez só
  async buscar(url, opts = {}) {
    const ler = !opts.method || opts.method === 'GET'; const esperas = ler && !this.fora ? [700, 1800] : []; // já se sabe que caiu: responde na hora
    for (let i = 0; ; i += 1) {
      try { const r = await fetch(url, opts); if (this.fora) this.voltou(); return r; }
      catch (e) {
        if (!(e instanceof TypeError)) throw e;
        if (i >= 1 || !ler) this.caiu();
        if (i >= esperas.length || this.saindo) {
          if (ler) this.leituraFalhou = true;
          const erro = new Error(ler ? this.LER : this.GRAVAR); erro.semConexao = true; throw erro;
        }
        await new Promise((ok) => setTimeout(ok, esperas[i]));
      }
    }
  },
};
window.Conexao = Conexao;
// sair da página cancela o que estava carregando: isso não é queda
window.addEventListener('beforeunload', () => { Conexao.saindo = true; setTimeout(() => { Conexao.saindo = false; }, 4000); });
window.addEventListener('hashchange', () => { Conexao.leituraFalhou = false; });
window.addEventListener('offline', () => Conexao.conferir());
window.addEventListener('online', () => { if (Conexao.fora) Conexao.conferir(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && Conexao.fora) Conexao.conferir(); });

// Camada de acesso a API com token JWT
const API = {
  get token() { return localStorage.getItem('os_token'); },
  set token(v) { v ? localStorage.setItem('os_token', v) : localStorage.removeItem('os_token'); },
  get user() {
    try { return JSON.parse(localStorage.getItem('os_user')); } catch { return null; }
  },
  set user(v) { v ? localStorage.setItem('os_user', JSON.stringify(v)) : localStorage.removeItem('os_user'); },

  async request(method, url, body, isForm = false) {
    const opts = { method, headers: {} };
    if (this.token) opts.headers.Authorization = 'Bearer ' + this.token;
    if (body !== undefined && !isForm) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    } else if (body !== undefined && isForm) {
      opts.body = body;
    }
    const res = await Conexao.buscar('/api' + url, opts);
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 && !url.includes('/auth/login')) {
        if (this.inPreview) {
          // a previa expirou ou foi encerrada: volta para a conta real
          this.restoreRealSession();
          window.location.href = '/app.html#/admin/roles';
        } else {
          this.logout();
          window.location.hash = '#/login';
        }
      }
      if (data.inventario_desligado && window.Inv) Inv.mudou(false); // (22/12/2026) desligaram enquanto esta aba estava aberta
      const e = new Error(data.error || 'Erro na requisição');
      e.status = res.status;
      e.data = data;
      throw e;
    }
    return data;
  },
  get(url) { return this.request('GET', url); },
  post(url, body, form) { return this.request('POST', url, body, form); },
  patch(url, body) { return this.request('PATCH', url, body); },
  put(url, body) { return this.request('PUT', url, body); },
  del(url) { return this.request('DELETE', url); },
  logout() {
    this.token = null; this.user = null;
    localStorage.removeItem('os_real_token'); localStorage.removeItem('os_real_user');
  },

  // ---- Visualizacao de cargos ----
  // Guarda a sessao real do admin e passa a usar o token da previa
  get inPreview() { return !!localStorage.getItem('os_real_token'); },
  startPreview(token, user) {
    if (!this.inPreview) {
      localStorage.setItem('os_real_token', this.token);
      localStorage.setItem('os_real_user', localStorage.getItem('os_user') || '');
    }
    this.token = token; this.user = user;
  },
  restoreRealSession() {
    const t = localStorage.getItem('os_real_token');
    const u = localStorage.getItem('os_real_user');
    localStorage.removeItem('os_real_token'); localStorage.removeItem('os_real_user');
    if (t) { this.token = t; if (u) localStorage.setItem('os_user', u); }
  },
  async endPreview() {
    try { await this.request('DELETE', '/permissions/preview'); } catch {}
    this.restoreRealSession();
  },
};
