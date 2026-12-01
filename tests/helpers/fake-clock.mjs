// Relógio fixo para reproduzir a virada do mês (UTC × São Paulo). Uso: FAKE_NOW=<ISO> node --import ./fake-clock.mjs
const fixed = Date.parse(process.env.FAKE_NOW);
const Real = Date;
const offset = fixed - Real.now();
class FakeDate extends Real { constructor(...a) { if (a.length === 0) super(Real.now() + offset); else super(...a); } static now() { return Real.now() + offset; } }
globalThis.Date = FakeDate;
