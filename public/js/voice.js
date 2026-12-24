// Vos dicta et notificacoes por voz no navegador (Web Speech API)
const Voice = {
  enabled: true,
  newTicketVoice: true,
  speaking: false,

  init(settings) {
    this.enabled = settings['app.voice_enabled'] !== false;
    this.newTicketVoice = settings['app.voice_new_ticket'] !== false;
  },

  supported() {
    return 'speechSynthesis' in window;
  },

  // (16/12/2026) um contexto de áudio só, destravado no primeiro clique ou tecla (o navegador não toca som antes disso)
  _ctx: null,
  audio() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!this._ctx) { try { this._ctx = new Ctx(); } catch { return null; } }
    if (this._ctx.state === 'suspended') this._ctx.resume().catch(() => {});
    return this._ctx;
  },

  // (16/12/2026) bip do chamado novo pela urgência (prioridade da urgência), curto (até 1,5 s):
  //   1 Requisição: um toque suave · 2 Operação prejudicada: dois toques subindo · 3 Parada iminente: três toques
  //   4 Operação parada: alarme curto (toques rápidos alternados e um mais longo no fim)
  TOQUES: {
    1: [[660, 0, 0.3, 'sine', 0.16]],
    2: [[660, 0, 0.2, 'sine', 0.18], [880, 0.24, 0.28, 'sine', 0.18]],
    3: [[880, 0, 0.16, 'triangle', 0.24], [880, 0.22, 0.16, 'triangle', 0.24], [1175, 0.44, 0.32, 'triangle', 0.24]],
    4: [[988, 0, 0.13, 'square', 0.11], [740, 0.17, 0.13, 'square', 0.11], [988, 0.34, 0.13, 'square', 0.11], [740, 0.51, 0.13, 'square', 0.11],
      [988, 0.68, 0.13, 'square', 0.11], [1319, 0.88, 0.45, 'square', 0.11]],
  },
  bipUrgencia(prioridade, forcar = false) {
    if (!this.enabled && !forcar) return;
    const ctx = this.audio();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + 0.03;
      (this.TOQUES[Math.min(4, Math.max(1, Number(prioridade) || 1))] || []).forEach(([freq, ini, dur, tipo, vol]) => {
        const osc = ctx.createOscillator(); const gain = ctx.createGain();
        osc.type = tipo; osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, t0 + ini);
        gain.gain.exponentialRampToValueAtTime(vol, t0 + ini + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + ini + dur);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t0 + ini); osc.stop(t0 + ini + dur + 0.02);
      });
    } catch { /* sem som */ }
  },

  // Emite um alerta sonoro curto (beep) mesmo sem voz customizada
  beep() {
    try {
      const ctx = this.audio();
      if (!ctx) return;
      for (let i = 0; i < 2; i++) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = i === 0 ? 880 : 660;
        gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.25);
        gain.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + i * 0.25 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.25 + 0.22);
        osc.connect(gain).connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.25);
        osc.stop(ctx.currentTime + i * 0.25 + 0.23);
      }
    } catch { /* ignore */ }
  },

  speak(text) {
    if (!this.enabled || !this.supported()) return;
    try {
      speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'pt-BR';
      utter.rate = 1.05;
      // prefere uma voz pt-BR quando disponivel
      const voices = speechSynthesis.getVoices();
      const pt = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('pt'));
      if (pt) utter.voice = pt;
      speechSynthesis.speak(utter);
    } catch { /* ignore */ }
  },

  announceNewTicket(ticket) {
    this.bipUrgencia(ticket && ticket.priority);
    if (this.enabled && this.newTicketVoice) {
      this.speak(`Novo chamado ${ticket.number || ''} aberto por ${ticket.requester_name || ''}. ${ticket.title || ''}`);
    }
  },
};
// destrava o som no primeiro clique ou tecla (o navegador só deixa tocar depois de uma ação da pessoa)
['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, () => Voice.audio(), { once: true, capture: true }));
