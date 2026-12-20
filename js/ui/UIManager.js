export const MODE_LABELS = {
  phoenix: '復興祈願 ─ 不死鳥',
  giant: '正三尺玉',
  senrin: '彩雲孔雀千輪',
  colorChange: '職人の技 ─ 変色菊',
};

const BUTTONS = {
  btnPhoenix: 'phoenix',
  btnGiant: 'giant',
  btnSenrin: 'senrin',
  btnColorChange: 'colorChange',
};

export class UIManager {
  constructor() {
    this.mode = 'senrin';
    this.labelEl = document.getElementById('type-label');
    this._labelTimer = null;

    for (const [id, mode] of Object.entries(BUTTONS)) {
      const btn = document.getElementById(id);
      if (!btn) continue;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setMode(mode);
      });
      btn.addEventListener('touchend', (e) => e.stopPropagation());
    }
  }

  setMode(mode) {
    this.mode = mode;
    for (const [id, m] of Object.entries(BUTTONS)) {
      document.getElementById(id)?.classList.toggle('active', m === mode);
    }
  }

  getMode() {
    return this.mode;
  }

  showLabel(text) {
    if (!this.labelEl) return;
    this.labelEl.textContent = text;
    this.labelEl.style.opacity = '1';
    clearTimeout(this._labelTimer);
    this._labelTimer = setTimeout(() => { this.labelEl.style.opacity = '0'; }, 1800);
  }
}
