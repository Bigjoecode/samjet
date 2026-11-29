// Live sermon transcription through Deepgram's streaming API.
// The microphone (or a mixer feed plugged in as an input) is streamed in small
// chunks; Deepgram sends back interim and final text.

export class Transcriber {
  // stream: listen to this instead of a microphone (a recording played for practice).
  // keyterms: words the church uses that Deepgram should listen for (names, places, Yoruba words).
  constructor({ apiKey, deviceId, onText, onStatus, stream = null, keyterms = [] }) {
    this.apiKey = apiKey;
    this.deviceId = deviceId;
    this.givenStream = stream;
    this.keyterms = (keyterms || []).map((k) => String(k).trim()).filter((k) => k && k.length <= 50).slice(0, 50);
    this.onText = onText; // ({ text, isFinal })
    this.onStatus = onStatus; // ('connecting' | 'listening' | 'stopped' | 'error', detail?)
    this.stopped = true;
    this.retries = 0;
  }

  static async listInputs() {
    try {
      // Labels only show up after permission has been granted once.
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
    } catch { /* ignore */ }
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'audioinput').map((d) => ({ id: d.deviceId, label: d.label || 'Microphone' }));
  }

  async start() {
    if (!this.apiKey) throw new Error('Add your Deepgram API key in Settings first.');
    this.stopped = false;
    this.onStatus('connecting');
    this.stream = this.givenStream || await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: this.deviceId ? { exact: this.deviceId } : undefined,
        echoCancellation: false,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    this.connect();
  }

  connect() {
    const params = new URLSearchParams({
      model: 'nova-3',
      language: 'en',
      smart_format: 'true',
      interim_results: 'true',
      punctuate: 'true',
      endpointing: '300',
      // Help the model with book names it might otherwise mishear.
      keyterm: 'Habakkuk',
    });
    for (const k of ['Philippians', 'Thessalonians', 'Colossians', 'Ecclesiastes', 'Deuteronomy', 'Zephaniah', 'Lamentations']) params.append('keyterm', k);
    for (const k of this.keyterms) params.append('keyterm', k);
    const ws = new WebSocket(`wss://api.deepgram.com/v1/listen?${params}`, ['token', this.apiKey]);
    this.ws = ws;

    ws.onopen = () => {
      this.retries = 0;
      this.onStatus('listening');
      this.recorder = new MediaRecorder(this.stream, { mimeType: 'audio/webm;codecs=opus' });
      this.recorder.ondataavailable = (e) => {
        if (e.data.size > 0 && ws.readyState === WebSocket.OPEN) ws.send(e.data);
      };
      this.recorder.start(250);
      this.keepAlive = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: 'KeepAlive' })), 8000);
    };
    ws.onmessage = (msg) => {
      let data;
      try { data = JSON.parse(msg.data); } catch { return; }
      if (data.type !== 'Results') return;
      const text = data.channel?.alternatives?.[0]?.transcript || '';
      if (text) this.onText({ text, isFinal: !!data.is_final });
    };
    ws.onerror = () => this.onStatus('error', 'Could not reach Deepgram. Check the internet and the API key.');
    ws.onclose = (e) => {
      this.teardownRecorder();
      if (this.stopped) return;
      if (e.code === 1008 || e.code === 4001) {
        this.onStatus('error', 'Deepgram refused the API key.');
        this.stop();
        return;
      }
      // Dropped connection mid-service: reconnect with backoff.
      const delay = Math.min(1000 * 2 ** this.retries++, 15000);
      this.onStatus('connecting', `Reconnecting in ${Math.round(delay / 1000)}s…`);
      this.reconnectTimer = setTimeout(() => !this.stopped && this.connect(), delay);
    };
  }

  teardownRecorder() {
    clearInterval(this.keepAlive);
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
    this.recorder = null;
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.reconnectTimer);
    this.teardownRecorder();
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try { this.ws.send(JSON.stringify({ type: 'CloseStream' })); } catch { /* ignore */ }
      this.ws.close();
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.onStatus('stopped');
  }
}
