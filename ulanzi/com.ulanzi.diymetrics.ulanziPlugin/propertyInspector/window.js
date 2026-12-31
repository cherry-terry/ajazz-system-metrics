// The settings window talks to Ulanzi Studio through this stand-in for the Stream Dock WebSocket.
class UlanziSocket {
  constructor() {
    const q = new URLSearchParams(location.search), me = { uuid: q.get('uuid') || '', key: q.get('key') || '', actionid: q.get('actionid') || '' };
    this.me = me;
    this.ws = new WebSocket(`ws://${q.get('address') || '127.0.0.1'}:${q.get('port') || 3906}`);
    this.ws.onopen = () => { this.ws.send(JSON.stringify({ code: 0, cmd: 'connected', ...me })); this.onopen(); };
    this.ws.onmessage = e => {
      const d = JSON.parse(e.data);
      if (!d || (d.code !== undefined && d.cmdType !== 'REQUEST')) return;
      const saved = d.cmd === 'didReceiveSettings' ? d.settings : /^(add|paramfromapp|paramfromplugin)$/.test(d.cmd) ? d.param : null;
      if (saved && Object.keys(saved).length) this.tell('didReceiveSettings', { settings: saved });
      if (d.cmd === 'sendToPropertyInspector') this.tell(d.cmd, d.payload);
      if (d.cmd === 'selectdialog' && d.path && this.input) { // hand the path to the file field, as Stream Dock does
        const input = this.input; this.input = null;
        Object.defineProperty(input, 'files', { configurable: true, value: [{ name: d.path, path: d.path.replace(/%/g, '%25') }] });
        input.dispatchEvent(new Event('change'));
      }
    };
    addEventListener('pagehide', () => this.send(JSON.stringify({ event: 'sendToPlugin', payload: { type: 'windowClosed' } })));
    // A browser hides the path of a chosen file, so programs and sounds are chosen in the dialog of Ulanzi Studio. Pictures need only the content.
    document.addEventListener('click', e => {
      const t = e.target;
      if (!t.matches || !t.matches('input[type=file]') || /image/.test(t.accept)) return;
      e.preventDefault(); this.input = t;
      this.ws.send(JSON.stringify({ cmd: 'selectdialog', ...me, type: 'file', filter: `files(${t.accept.split(',').map(x => '*' + x.trim()).join(' ')})` }));
    }, true);
  }
  get readyState() { return this.ws.readyState; }
  tell(event, payload) { this.onmessage({ data: JSON.stringify({ event, payload }) }); }
  send(text) {
    const m = JSON.parse(text), out = (cmd, o) => this.ws.send(JSON.stringify({ cmd, ...this.me, ...o }));
    if (m.event === 'sendToPlugin') out('sendToPlugin', { payload: m.payload });
    if (m.event === 'setSettings') out('paramfromplugin', { param: m.payload });
    if (m.event === 'openUrl') out('openurl', { url: m.payload.url, local: false, param: null });
  }
}
