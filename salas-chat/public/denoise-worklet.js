/* Supressor de ruido espectral (sem bibliotecas externas).
 *
 * Como funciona: o som e dividido em pedacinhos de ~10 ms, passado para o dominio da
 * frequencia (FFT), e cada faixa de frequencia recebe um ganho entre "quase mudo" e "inteiro":
 *  - o piso de ruido de cada faixa e aprendido sozinho (minimo acompanhado com subida lenta);
 *  - faixas onde so tem ruido sao abaixadas; faixas onde a voz se destaca do ruido ficam;
 *  - o ganho e suavizado no tempo e na frequencia para nao criar "chiados musicais".
 * Funciona bem com ruidos constantes (ventilador, ar-condicionado, chiado, zumbido).
 * Teclado e batidas rapidas so sao reduzidos em parte.
 */
const N = 512;            // tamanho da janela da FFT
const H = 128;            // passo (e o tamanho do bloco do AudioWorklet)
const BINS = N / 2 + 1;

class Denoise extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = (options && options.processorOptions) || {};
    this.active = 'active' in o ? !!o.active : true;
    this.strength = Math.min(10, Math.max(1, +o.strength || 5)); // 1 (suave) a 10 (agressivo)
    this.inBuf = new Float32Array(N);        // ultimas N amostras
    this.ola = new Float32Array(N);          // soma das janelas de saida
    this.win = new Float32Array(N);
    for (let i = 0; i < N; i++) this.win[i] = Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    this.re = new Float32Array(N);
    this.im = new Float32Array(N);
    this.Ps = new Float32Array(BINS);        // potencia suavizada
    this.Nm = new Float32Array(BINS);        // piso de ruido
    this.G = new Float32Array(BINS).fill(1); // ganho do quadro anterior
    this.gam = new Float32Array(BINS).fill(1);
    this.Gs = new Float32Array(BINS);        // ganho final por faixa
    this.Gf = new Float32Array(BINS);        // ganho suavizado entre faixas
    this.lam = new Float32Array(BINS);       // potencia do ruido (estimativa)
    this.frames = 0;

    // tabelas da FFT
    this.rev = new Uint16Array(N);
    const bits = Math.log2(N);
    for (let i = 0; i < N; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.cosT = new Float32Array(N / 2);
    this.sinT = new Float32Array(N / 2);
    for (let i = 0; i < N / 2; i++) {
      this.cosT[i] = Math.cos((2 * Math.PI * i) / N);
      this.sinT[i] = -Math.sin((2 * Math.PI * i) / N);
    }

    this.port.onmessage = (e) => {
      const d = e.data || {};
      if ('strength' in d) this.strength = Math.min(10, Math.max(1, +d.strength || 5));
      if ('active' in d) {
        const on = !!d.active;
        if (on && !this.active) this.reset();
        this.active = on;
      }
    };
  }

  reset() {
    this.inBuf.fill(0);
    this.ola.fill(0);
    this.G.fill(1);
    this.gam.fill(1);
    this.frames = 0;
  }

  fft(re, im, inverse) {
    const n = N, rev = this.rev;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let start = 0; start < n; start += size) {
        for (let k = 0, t = 0; k < half; k++, t += step) {
          const wr = this.cosT[t], wi = inverse ? -this.sinT[t] : this.sinT[t];
          const a = start + k, b = a + half;
          const xr = re[b] * wr - im[b] * wi;
          const xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
        }
      }
    }
  }

  process(inputs, outputs) {
    const input = inputs[0], output = outputs[0];
    if (!input || !input.length) return true;
    const inp = input[0], out = output[0];

    if (!this.active) {
      for (let c = 0; c < output.length; c++) output[c].set(input[Math.min(c, input.length - 1)]);
      return true;
    }

    // entra um bloco novo de H amostras
    this.inBuf.copyWithin(0, H);
    this.inBuf.set(inp, N - H);

    const re = this.re, im = this.im, win = this.win;
    for (let i = 0; i < N; i++) { re[i] = this.inBuf[i] * win[i]; im[i] = 0; }
    this.fft(re, im, false);

    // parametros a partir da "agressividade" (1 a 10)
    const sgn = this.strength;
    const expo = 1 + 0.22 * (sgn - 1);                                 // 1,0 .. 3,0: deixa o corte mais firme
    const gmin = Math.pow(10, -(10 + 2.2 * sgn) / 20);                 // -12 dB .. -32 dB
    const ALPHA = 0.98;                                                // suavizacao "decision-directed"
    const RISE = 1.0003;                                               // o minimo sobe devagar
    const Ps = this.Ps, Nm = this.Nm, G = this.G, gam = this.gam, Gs = this.Gs, lam = this.lam;
    const first = this.frames === 0;
    for (let k = 0; k < BINS; k++) {
      const p = re[k] * re[k] + im[k] * im[k] + 1e-12;
      if (first) { Ps[k] = p; Nm[k] = p; lam[k] = p; }
      Ps[k] = 0.75 * Ps[k] + 0.25 * p;
      if (Ps[k] < Nm[k]) Nm[k] = Ps[k]; else Nm[k] = Nm[k] * RISE + 1e-14;
      // ha voz nesta faixa? (energia bem acima do minimo recente)
      const voz = Ps[k] > 4.5 * Nm[k];
      if (this.frames < 25) lam[k] = 0.9 * lam[k] + 0.1 * p;            // aprende o ambiente no comeco
      else if (!voz) lam[k] = 0.93 * lam[k] + 0.07 * p;                  // so atualiza o ruido onde nao tem voz
      else lam[k] = lam[k] * RISE;
      const gamma = p / lam[k];                                          // SNR a posteriori
      const xi = ALPHA * G[k] * G[k] * gam[k] + (1 - ALPHA) * Math.max(gamma - 1, 0); // SNR a priori
      gam[k] = gamma;
      let g = xi / (1 + xi);
      G[k] = g;                                                          // guarda o ganho "puro" para o proximo quadro
      g = Math.pow(g, expo);
      if (g < gmin) g = gmin;
      Gs[k] = g;
    }
    this.frames++;

    // aprende o ruido por alguns quadros antes de cortar (~0,25 s)
    const warm = this.frames < 90 ? this.frames / 90 : 1;

    // suaviza o ganho entre faixas vizinhas (menos "chiado musical")
    const Gf = this.Gf;
    Gf[0] = Gs[0];
    Gf[BINS - 1] = Gs[BINS - 1];
    for (let k = 1; k < BINS - 1; k++) Gf[k] = 0.25 * Gs[k - 1] + 0.5 * Gs[k] + 0.25 * Gs[k + 1];

    for (let k = 0; k < BINS; k++) {
      const g = 1 - warm * (1 - Gf[k]);
      re[k] *= g; im[k] *= g;
      if (k > 0 && k < N / 2) { re[N - k] = re[k]; im[N - k] = -im[k]; }
    }

    this.fft(re, im, true);
    const ola = this.ola;
    const scale = 0.5 / N; // janelas sqrt-Hann com 75% de sobreposicao somam 2
    for (let i = 0; i < N; i++) ola[i] += re[i] * win[i] * scale;

    out.set(ola.subarray(0, H));
    ola.copyWithin(0, H);
    ola.fill(0, N - H);

    for (let c = 1; c < output.length; c++) output[c].set(out);
    return true;
  }
}
registerProcessor('gulocord-denoise', Denoise);
