export interface DebugLayerToggle {
  label: string;
  initial: boolean;
  onToggle: (visible: boolean) => void;
}

/**
 * F5 Scene-Layer Diagnostic Panel allowing live toggling of sky dome, ocean,
 * terrain, props, traffic, and post-processing passes to isolate rendering issues.
 */
export class DebugLayersPanel {
  private readonly root: HTMLDivElement;
  private visible = false;

  constructor(container: HTMLElement, toggles: DebugLayerToggle[]) {
    this.root = document.createElement('div');
    this.root.className = 'sl-glass';
    this.root.style.cssText =
      'position:fixed;right:24px;bottom:84px;display:none;flex-direction:column;gap:6px;padding:12px 14px;min-width:210px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#edf1f7;z-index:60;';

    const title = document.createElement('div');
    title.textContent = 'SCENE LAYERS [F5]';
    title.style.cssText =
      'font-size:11px;font-weight:700;letter-spacing:0.14em;color:#ffcb8c;margin-bottom:2px;';
    this.root.appendChild(title);

    for (const t of toggles) {
      const row = document.createElement('label');
      row.style.cssText = 'display:flex;align-items:center;gap:8px;cursor:pointer;';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = t.initial;
      cb.onchange = () => t.onToggle(cb.checked);
      const span = document.createElement('span');
      span.textContent = t.label;
      row.append(cb, span);
      this.root.appendChild(row);
    }

    container.appendChild(this.root);
  }

  public toggle(): void {
    this.visible = !this.visible;
    this.root.style.display = this.visible ? 'flex' : 'none';
  }

  public dispose(): void {
    this.root.remove();
  }
}
