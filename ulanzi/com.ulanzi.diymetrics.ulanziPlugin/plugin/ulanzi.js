// Speaks the Ulanzi Studio protocol and looks like the Stream Dock WebSocket to index.js.
// Protocol: https://github.com/UlanziTechnology/UlanziDeckPlugin-SDK
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { EventEmitter } = require('events');
const WS = require('ws');

const MAIN = 'com.ulanzi.ulanzistudio.diymetrics', PREFIX = 'com.diy.metrics.';
const FILE = path.join(os.homedir(), '.metrics-ulanzi.json'); // the timer, shared settings and history
const NEAR_MS = 1500; // "run" this close to a key event belongs to the same press

class Ulanzi extends EventEmitter {
    constructor() {
        super();
        this.keys = new Map(); // context -> { active, image, touched }
        this.ws = new WS(`ws://${process.argv[2] || '127.0.0.1'}:${process.argv[3] || 3906}`);
        this.ws.on('open', () => { this.raw({ code: 0, cmd: 'connected', uuid: MAIN }); this.emit('open'); });
        this.ws.on('close', () => this.emit('close'));
        this.ws.on('error', e => this.emit('error', e));
        this.ws.on('message', raw => { let d; try { d = JSON.parse(raw.toString()); } catch (_) { return; } if (d) this.receive(d); });
    }
    get readyState() { return this.ws.readyState; }
    raw(o) { if (this.ws.readyState === WS.OPEN) this.ws.send(JSON.stringify(o)); }
    pass(event, context, payload) { this.emit('message', JSON.stringify({ event, context, action: PREFIX + String(context).split('___')[0].split('.').pop(), payload })); }

    // ---------- from Ulanzi Studio ----------
    receive(d) {
        if (d.code !== undefined && d.cmdType !== 'REQUEST') return; // answers to our own messages
        this.raw(Object.assign({ uuid: MAIN, key: '', actionid: '', code: 0 }, d));
        if (d.cmd === 'clear') {
            for (const x of Array.isArray(d.param) ? d.param : []) { const c = id(x); this.keys.delete(c); this.pass('willDisappear', c); }
            return;
        }
        if (!d.uuid || d.uuid === MAIN) return;
        const c = id(d), settings = d.param && typeof d.param === 'object' && Object.keys(d.param).length ? d.param : null;
        const fresh = !this.keys.has(c);
        if (fresh) {
            if (d.cmd === 'setactive' && !on(d.active)) return;
            this.keys.set(c, { active: true, image: null, touched: 0 });
            this.pass('willAppear', c, { settings: settings || {} });
        }
        const k = this.keys.get(c), knob = /^dial/.test(d.cmd), press = (down, up) => { k.touched = Date.now(); k.down = down && !up; if (down) this.pass('keyDown', c, { knob }); if (up) this.pass('keyUp', c, { knob }); };
        switch (d.cmd) {
            case 'add': case 'paramfromapp': case 'paramfromplugin':
                if (!fresh && settings) this.pass('didReceiveSettings', c, { settings });
                if (d.cmd === 'add') this.show(c, true);
                break;
            case 'didReceiveSettings': if (d.settings && Object.keys(d.settings).length) this.pass('didReceiveSettings', c, { settings: d.settings }); break;
            case 'setactive': this.show(c, on(d.active)); break;
            case 'keydown': case 'dialdown': press(true, false); break;
            case 'keyup': case 'dialup': press(false, true); break;
            case 'run': if (!k.down && Date.now() - k.touched > NEAR_MS) press(true, true); break; // a press without its own key events
            case 'dialrotate': this.pass('dialRotate', c, { ticks: /left/.test(d.rotateEvent) ? -1 : 1 }); break;
            case 'sendToPlugin': if (d.payload && d.payload.type === 'windowClosed') this.pass('propertyInspectorDidDisappear', c); else this.pass('sendToPlugin', c, d.payload); break;
        }
    }
    show(c, active) { // a key on a hidden page gets its last picture when the page comes back
        const k = this.keys.get(c); k.active = active;
        if (active && k.image) this.image(c, k.image);
    }
    image(c, data) { this.raw({ cmd: 'state', uuid: MAIN, key: '', actionid: '', param: { statelist: [Object.assign(parts(c), { type: 1, data, textData: '', showtext: false })] } }); }

    // ---------- from the plugin ----------
    send(text) {
        const m = JSON.parse(text), k = this.keys.get(m.context);
        switch (m.event) {
            case 'setImage': if (k) { k.image = m.payload.image; if (k.active) this.image(m.context, k.image); } break;
            case 'setSettings': if (k) this.raw(Object.assign({ cmd: 'paramfromplugin' }, parts(m.context), { param: m.payload })); break;
            case 'showAlert': if (k) this.raw(Object.assign({ cmd: 'showAlert' }, parts(m.context))); break;
            case 'openUrl': this.raw({ cmd: 'openurl', uuid: MAIN, key: '', actionid: '', url: m.payload.url, local: false, param: null }); break;
            case 'sendToPropertyInspector': this.raw(Object.assign({ cmd: 'sendToPropertyInspector' }, parts(m.context), { payload: m.payload })); break;
            case 'getGlobalSettings': { let settings = {}; try { settings = JSON.parse(fs.readFileSync(FILE, 'utf8')) || {}; } catch (_) {} setImmediate(() => this.emit('message', JSON.stringify({ event: 'didReceiveGlobalSettings', payload: { settings } }))); break; }
            case 'setGlobalSettings': fs.writeFileSync(FILE + '.tmp', JSON.stringify(m.payload)); fs.renameSync(FILE + '.tmp', FILE); break;
        }
    }
}
Ulanzi.OPEN = WS.OPEN;
const id = (d) => `${d.uuid}___${d.key}___${d.actionid}`;
const parts = (c) => { const [uuid, key, actionid] = c.split('___'); return { uuid, key, actionid }; };
const on = (v) => String(v) === 'true' || v === 1;
module.exports = Ulanzi;
