import { CAR_ORDER, CAR_SPECS, CarId } from '../vehicle/VehicleModel';
import { GearLabel } from '../vehicle/VehiclePhysics';
import { TimeSpeedMode } from '../world/SkyAndLighting';

export interface HUDCallbacks {
  onStartDrive: () => void;
  onSelectCar: (carId: CarId) => void;
  onSelectColor: (hex: number) => void;
  onSetTimeHours: (hour: number) => void;
  onSetTimeSpeed: (mode: TimeSpeedMode) => void;
  onToggleBloom: (enabled: boolean) => void;
  onToggleRain: (enabled: boolean) => void;
  onToggleMute: () => boolean;
}

/**
 * Minimal translucent dark-glass HUD overlay for SALTLINE's endless highway:
 * - Frameless title screen overlay with single crisp DRIVE button
 * - Top-left SALTLINE badge, Sound Mute toggle, and Distance (KM) + Biome + Live Clock
 * - Top-right collapsible Garage / Settings drawer (Cars, Paint, Day/Night, Render, Bloom)
 * - Top-center popup Drift Score / Combo counter (only visible while drifting)
 * - Bottom-left controls hint & Bottom-right FPS + Gear + glowing RPM bar + KM/H cluster
 * - Peripheral radial speed lines above 160 KM/H + Photo Mode (P) clean HUD hide
 */
export class HUD {
  private readonly root: HTMLDivElement;
  private readonly uiLayer: HTMLDivElement;
  private readonly titleOverlay: HTMLDivElement;
  private readonly driveBtn: HTMLButtonElement;

  private readonly speedLinesCanvas: HTMLCanvasElement;
  private readonly speedLinesCtx: CanvasRenderingContext2D;
  private speedLinesCleared = true;

  private readonly distanceEl: HTMLSpanElement;
  private readonly biomeBadgeEl: HTMLSpanElement;
  private readonly clockBadgeEl: HTMLSpanElement;

  private readonly driftBanner: HTMLDivElement;
  private readonly driftScoreEl: HTMLSpanElement;
  private readonly driftComboEl: HTMLSpanElement;

  private readonly controlsHint: HTMLDivElement;
  private readonly fpsValueEl: HTMLSpanElement;
  private readonly gearValueEl: HTMLSpanElement;
  private readonly rpmFillEl: HTMLDivElement;
  private readonly speedValueEl: HTMLSpanElement;
  private readonly rpmNeedleEl: SVGLineElement;
  private readonly rpmArcEl: SVGPathElement;
  private readonly shiftLeds: HTMLDivElement[] = [];
  private readonly muteBtn: HTMLButtonElement;

  private readonly garageToggleBtn: HTMLButtonElement;
  private readonly garageToggleText: HTMLSpanElement;
  private readonly garageDrawer: HTMLDivElement;
  private readonly carButtons = new Map<CarId, HTMLButtonElement>();
  private readonly timeSpeedButtons = new Map<TimeSpeedMode, HTMLButtonElement>();
  private readonly timeSlider: HTMLInputElement;
  private readonly timeReadoutEl: HTMLSpanElement;
  private readonly swatchRow: HTMLDivElement;
  private readonly bloomToggleBtn: HTMLButtonElement;
  private readonly rainToggleBtn: HTMLButtonElement;
  private readonly debugPanel: HTMLDivElement;
  private readonly debugRows: Record<'dist' | 'stage' | 'elev' | 'grad' | 'curv', HTMLSpanElement>;
  private debugVisible = false;

  private readonly callbacks: HUDCallbacks;
  private garageOpen = false;
  private titleDismissed = false;
  private photoMode = false;

  private activeCarId: CarId = 'bmw_m4';
  private activeColorHex: number = CAR_SPECS.bmw_m4.defaultColor;
  private activeTimeSpeed: TimeSpeedMode = 'live';
  private bloomEnabled = true;
  private rainEnabled = false;
  private audioMuted = false;

  private lastDisplayedFps = -1;
  private lastDisplayedSpeed = -1;
  private lastDisplayedGear: GearLabel | '' = '';
  private lastDisplayedRpmPct = -1;
  private lastDisplayedDistStr = '';
  private lastDisplayedClockStr = '';
  private lastDisplayedBiomeStr = '';
  private isDraggingTimeSlider = false;

  private readonly handleResizeBound: () => void;

  constructor(container: HTMLElement, callbacks: HUDCallbacks) {
    this.callbacks = callbacks;

    // 1. Peripheral speed lines canvas (below HUD layer, hidden unless > 160 KM/H)
    this.speedLinesCanvas = document.createElement('canvas');
    this.speedLinesCanvas.style.cssText = [
      'position: fixed',
      'inset: 0',
      'width: 100%',
      'height: 100%',
      'pointer-events: none',
      'z-index: 5',
    ].join(';');
    this.speedLinesCtx = this.speedLinesCanvas.getContext('2d')!;
    container.appendChild(this.speedLinesCanvas);
    this.resizeSpeedLinesCanvas();

    this.root = document.createElement('div');
    this.root.style.cssText = [
      'position: fixed',
      'inset: 0',
      'pointer-events: none',
      'z-index: 10',
    ].join(';');

    this.uiLayer = document.createElement('div');
    this.uiLayer.style.cssText = [
      'position: absolute',
      'inset: 0',
      'display: flex',
      'flex-direction: column',
      'justify-content: space-between',
      'padding: 22px 26px',
      'transition: opacity 220ms ease',
    ].join(';');

    // 2. Frameless Title Screen Overlay with crisp DRIVE button
    this.titleOverlay = document.createElement('div');
    this.titleOverlay.style.cssText = [
      'position: absolute',
      'inset: 0',
      'display: flex',
      'flex-direction: column',
      'align-items: center',
      'justify-content: center',
      'gap: 18px',
      'background: radial-gradient(circle at center, rgba(9, 13, 22, 0.25) 0%, rgba(9, 13, 22, 0.62) 100%)',
      'pointer-events: auto',
      'z-index: 20',
      'opacity: 1',
      'transition: opacity 550ms ease',
    ].join(';');

    const titleLogo = document.createElement('div');
    titleLogo.style.cssText = [
      'color: rgba(255, 249, 238, 0.96)',
      'font-size: clamp(40px, 6vw, 68px)',
      'font-weight: 800',
      'letter-spacing: 0.42em',
      'padding-left: 0.42em',
      'text-transform: uppercase',
      'text-shadow: 0 12px 42px rgba(0, 0, 0, 0.45)',
    ].join(';');
    titleLogo.textContent = 'SALTLINE';

    const titleSub = document.createElement('div');
    titleSub.style.cssText = [
      'color: rgba(255, 214, 165, 0.84)',
      'font-size: 11px',
      'font-weight: 600',
      'letter-spacing: 0.34em',
      'padding-left: 0.34em',
      'text-transform: uppercase',
      'margin-top: -10px',
      'text-shadow: 0 2px 14px rgba(0, 0, 0, 0.5)',
    ].join(';');
    titleSub.textContent = 'ENDLESS PACIFIC COAST HIGHWAY';

    this.driveBtn = document.createElement('button');
    this.driveBtn.type = 'button';
    this.driveBtn.style.cssText = [
      'margin-top: 8px',
      'padding: 13px 44px',
      'border-radius: 999px',
      'border: 1px solid rgba(255, 203, 140, 0.72)',
      'background: rgba(14, 18, 28, 0.72)',
      'backdrop-filter: blur(12px)',
      '-webkit-backdrop-filter: blur(12px)',
      'color: #fff6e8',
      'font-family: inherit',
      'font-size: 13px',
      'font-weight: 700',
      'letter-spacing: 0.28em',
      'padding-left: calc(44px + 0.28em)',
      'text-transform: uppercase',
      'cursor: pointer',
      'box-shadow: 0 10px 30px rgba(0, 0, 0, 0.38)',
      'transition: transform 150ms ease, background 150ms ease, border-color 150ms ease',
    ].join(';');
    this.driveBtn.textContent = 'DRIVE';
    this.driveBtn.addEventListener('mouseenter', () => {
      this.driveBtn.style.background = 'rgba(255, 203, 140, 0.22)';
      this.driveBtn.style.transform = 'scale(1.03)';
    });
    this.driveBtn.addEventListener('mouseleave', () => {
      this.driveBtn.style.background = 'rgba(14, 18, 28, 0.72)';
      this.driveBtn.style.transform = 'scale(1)';
    });
    this.driveBtn.addEventListener('click', () => {
      this.dismissTitleScreen();
      this.driveBtn.blur();
    });

    this.titleOverlay.appendChild(titleLogo);
    this.titleOverlay.appendChild(titleSub);
    this.titleOverlay.appendChild(this.driveBtn);
    this.root.appendChild(this.titleOverlay);

    // 3. Drift Score / Combo Banner (top-center popup during drifts)
    this.driftBanner = document.createElement('div');
    this.driftBanner.style.cssText = [
      'position: absolute',
      'top: 26px',
      'left: 50%',
      'transform: translateX(-50%)',
      'display: flex',
      'align-items: baseline',
      'gap: 10px',
      'padding: 8px 18px',
      'border-radius: 999px',
      'background: rgba(10, 14, 22, 0.62)',
      'backdrop-filter: blur(12px)',
      '-webkit-backdrop-filter: blur(12px)',
      'border: 1px solid rgba(255, 203, 140, 0.42)',
      'box-shadow: 0 8px 24px rgba(0, 0, 0, 0.32)',
      'opacity: 0',
      'transition: opacity 220ms ease',
      'font-variant-numeric: tabular-nums',
    ].join(';');

    const driftTag = document.createElement('span');
    driftTag.style.cssText = 'font-size: 10px; font-weight: 700; letter-spacing: 0.16em; color: rgba(255, 203, 140, 0.85);';
    driftTag.textContent = 'DRIFT';

    this.driftScoreEl = document.createElement('span');
    this.driftScoreEl.style.cssText = 'font-size: 20px; font-weight: 800; color: #fff8ee;';
    this.driftScoreEl.textContent = '0';

    this.driftComboEl = document.createElement('span');
    this.driftComboEl.style.cssText = 'font-size: 12px; font-weight: 700; color: #ff8c52;';
    this.driftComboEl.textContent = 'x1';

    this.driftBanner.appendChild(driftTag);
    this.driftBanner.appendChild(this.driftScoreEl);
    this.driftBanner.appendChild(this.driftComboEl);
    this.uiLayer.appendChild(this.driftBanner);

    // === TOP ROW ===
    const topRow = document.createElement('div');
    topRow.style.cssText = 'display: flex; justify-content: space-between; align-items: flex-start; gap: 16px;';

    // Top-left column: SALTLINE + Mute + Distance Driven (KM) + Biome + Live Clock
    const topLeftCol = document.createElement('div');
    topLeftCol.style.cssText = 'display: flex; flex-direction: column; gap: 8px; align-items: flex-start;';

    const topLeftRow = document.createElement('div');
    topLeftRow.style.cssText = 'display: flex; align-items: center; gap: 8px;';

    const titleBadge = document.createElement('div');
    titleBadge.style.cssText = [
      'padding: 9px 16px',
      'border-radius: 10px',
      'background: rgba(10, 14, 22, 0.52)',
      'backdrop-filter: blur(12px)',
      '-webkit-backdrop-filter: blur(12px)',
      'border: 1px solid rgba(255, 255, 255, 0.12)',
      'box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28)',
      'color: rgba(255, 250, 242, 0.96)',
      'font-size: 13px',
      'font-weight: 700',
      'letter-spacing: 0.28em',
      'text-transform: uppercase',
    ].join(';');
    titleBadge.textContent = 'SALTLINE';

    this.muteBtn = document.createElement('button');
    this.muteBtn.type = 'button';
    this.muteBtn.title = 'Toggle Engine & Coastal Audio (M)';
    this.muteBtn.style.cssText = [
      'pointer-events: auto',
      'padding: 9px 12px',
      'border-radius: 10px',
      'background: rgba(10, 14, 22, 0.52)',
      'backdrop-filter: blur(12px)',
      '-webkit-backdrop-filter: blur(12px)',
      'border: 1px solid rgba(255, 255, 255, 0.12)',
      'box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28)',
      'color: rgba(255, 255, 255, 0.8)',
      'font-family: inherit',
      'font-size: 10px',
      'font-weight: 600',
      'letter-spacing: 0.12em',
      'text-transform: uppercase',
      'cursor: pointer',
    ].join(';');
    this.muteBtn.addEventListener('click', () => {
      this.setMutedState(this.callbacks.onToggleMute());
      this.muteBtn.blur();
    });
    this.setMutedState(false);

    topLeftRow.appendChild(titleBadge);
    topLeftRow.appendChild(this.muteBtn);

    // Translucent Distance Driven (KM) + Biome + Live Clock Pill
    const statsPill = document.createElement('div');
    statsPill.style.cssText = [
      'display: flex',
      'align-items: center',
      'gap: 11px',
      'padding: 7px 13px',
      'border-radius: 9px',
      'background: rgba(10, 14, 22, 0.48)',
      'backdrop-filter: blur(10px)',
      '-webkit-backdrop-filter: blur(10px)',
      'border: 1px solid rgba(255, 255, 255, 0.10)',
      'font-size: 11px',
      'font-variant-numeric: tabular-nums',
    ].join(';');

    this.distanceEl = document.createElement('span');
    this.distanceEl.style.cssText = 'color: rgba(255, 255, 255, 0.94); font-weight: 700; letter-spacing: 0.04em;';
    this.distanceEl.textContent = '0.00 KM';

    const sep1 = document.createElement('span');
    sep1.style.cssText = 'color: rgba(255, 255, 255, 0.22);';
    sep1.textContent = '·';

    this.biomeBadgeEl = document.createElement('span');
    this.biomeBadgeEl.style.cssText = 'color: rgba(255, 255, 255, 0.72); font-size: 10px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase;';
    this.biomeBadgeEl.textContent = 'PACIFIC BEACH COAST';

    const sep2 = document.createElement('span');
    sep2.style.cssText = 'color: rgba(255, 255, 255, 0.22);';
    sep2.textContent = '·';

    this.clockBadgeEl = document.createElement('span');
    this.clockBadgeEl.style.cssText = 'color: rgba(255, 203, 140, 0.90); font-size: 10px; font-weight: 700; letter-spacing: 0.06em;';
    this.clockBadgeEl.textContent = '10:30 AM';

    statsPill.appendChild(this.distanceEl);
    statsPill.appendChild(sep1);
    statsPill.appendChild(this.biomeBadgeEl);
    statsPill.appendChild(sep2);
    statsPill.appendChild(this.clockBadgeEl);

    topLeftCol.appendChild(topLeftRow);
    topLeftCol.appendChild(statsPill);
    topRow.appendChild(topLeftCol);

    // Top-right collapsible Garage / Settings container
    const garageContainer = document.createElement('div');
    garageContainer.style.cssText = [
      'display: flex',
      'flex-direction: column',
      'align-items: flex-end',
      'gap: 8px',
      'pointer-events: auto',
    ].join(';');

    this.garageToggleBtn = document.createElement('button');
    this.garageToggleBtn.type = 'button';
    this.garageToggleBtn.style.cssText = [
      'display: flex',
      'align-items: center',
      'gap: 8px',
      'padding: 9px 14px',
      'border-radius: 10px',
      'background: rgba(10, 14, 22, 0.56)',
      'backdrop-filter: blur(12px)',
      '-webkit-backdrop-filter: blur(12px)',
      'border: 1px solid rgba(255, 255, 255, 0.14)',
      'box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28)',
      'color: rgba(255, 248, 238, 0.94)',
      'font-family: inherit',
      'font-size: 11px',
      'font-weight: 600',
      'letter-spacing: 0.12em',
      'text-transform: uppercase',
      'cursor: pointer',
      'transition: background 140ms ease, border-color 140ms ease',
    ].join(';');

    const garageTag = document.createElement('span');
    garageTag.style.cssText = 'color: rgba(255, 203, 140, 0.85); font-weight: 700;';
    garageTag.textContent = 'GARAGE';

    this.garageToggleText = document.createElement('span');
    this.garageToggleText.style.cssText = 'color: rgba(255, 255, 255, 0.78); letter-spacing: 0.05em; text-transform: none;';
    this.garageToggleText.textContent = `${CAR_SPECS.bmw_m4.brand} ${CAR_SPECS.bmw_m4.name} ▾`;

    this.garageToggleBtn.appendChild(garageTag);
    this.garageToggleBtn.appendChild(this.garageToggleText);
    this.garageToggleBtn.addEventListener('click', () => {
      this.garageOpen = !this.garageOpen;
      this.garageDrawer.style.display = this.garageOpen ? 'flex' : 'none';
      this.updateToggleLabel();
      this.garageToggleBtn.blur();
    });

    this.garageDrawer = document.createElement('div');
    this.garageDrawer.style.cssText = [
      'display: none',
      'flex-direction: column',
      'gap: 10px',
      'width: 264px',
      'padding: 12px',
      'border-radius: 12px',
      'background: rgba(10, 14, 22, 0.74)',
      'backdrop-filter: blur(16px)',
      '-webkit-backdrop-filter: blur(16px)',
      'border: 1px solid rgba(255, 255, 255, 0.13)',
      'box-shadow: 0 14px 36px rgba(0, 0, 0, 0.42)',
    ].join(';');

    const carsList = document.createElement('div');
    carsList.style.cssText = 'display: flex; flex-direction: column; gap: 5px;';

    for (const carId of CAR_ORDER) {
      const spec = CAR_SPECS[carId];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.style.cssText = [
        'display: flex',
        'flex-direction: column',
        'align-items: flex-start',
        'gap: 1px',
        'width: 100%',
        'padding: 7px 10px',
        'border-radius: 8px',
        'border: 1px solid transparent',
        'background: rgba(255, 255, 255, 0.04)',
        'color: rgba(255, 255, 255, 0.88)',
        'font-family: inherit',
        'text-align: left',
        'cursor: pointer',
        'transition: background 120ms ease, border-color 120ms ease',
      ].join(';');

      const nameLine = document.createElement('span');
      nameLine.style.cssText = 'font-size: 12px; font-weight: 600;';
      nameLine.textContent = `${spec.brand} ${spec.name}`;

      const subLine = document.createElement('span');
      subLine.style.cssText = 'font-size: 10px; color: rgba(255, 255, 255, 0.5);';
      subLine.textContent = spec.subtitle;

      btn.appendChild(nameLine);
      btn.appendChild(subLine);

      btn.addEventListener('click', () => {
        this.setActiveCar(carId, CAR_SPECS[carId].defaultColor);
        this.callbacks.onSelectCar(carId);
        btn.blur();
      });

      this.carButtons.set(carId, btn);
      carsList.appendChild(btn);
    }

    const paintSection = document.createElement('div');
    paintSection.style.cssText = 'display: flex; align-items: center; justify-content: space-between; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.09);';

    const paintLabel = document.createElement('span');
    paintLabel.style.cssText = 'font-size: 10px; font-weight: 600; letter-spacing: 0.1em; color: rgba(255,255,255,0.52); text-transform: uppercase;';
    paintLabel.textContent = 'Paint';

    this.swatchRow = document.createElement('div');
    this.swatchRow.style.cssText = 'display: flex; gap: 7px;';
    paintSection.appendChild(paintLabel);
    paintSection.appendChild(this.swatchRow);

    // Live Day/Night Cycle Controls
    const timeSection = document.createElement('div');
    timeSection.style.cssText = 'display: flex; flex-direction: column; gap: 7px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.09);';

    const timeHeader = document.createElement('div');
    timeHeader.style.cssText = 'display: flex; align-items: center; justify-content: space-between;';

    const timeLabel = document.createElement('span');
    timeLabel.style.cssText = 'font-size: 10px; font-weight: 600; letter-spacing: 0.1em; color: rgba(255,255,255,0.52); text-transform: uppercase;';
    timeLabel.textContent = 'Day / Night';

    this.timeReadoutEl = document.createElement('span');
    this.timeReadoutEl.style.cssText = 'font-size: 10px; font-weight: 700; color: #ffcb8c; font-variant-numeric: tabular-nums;';
    this.timeReadoutEl.textContent = '10:30 AM';

    timeHeader.appendChild(timeLabel);
    timeHeader.appendChild(this.timeReadoutEl);

    const speedRow = document.createElement('div');
    speedRow.style.cssText = 'display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px;';
    const speedModes: { id: TimeSpeedMode; label: string }[] = [
      { id: 'live', label: 'LIVE 1x' },
      { id: 'fast', label: 'FAST' },
      { id: 'pause', label: 'PAUSE' },
    ];
    for (const sm of speedModes) {
      const sBtn = document.createElement('button');
      sBtn.type = 'button';
      sBtn.style.cssText = [
        'padding: 4px 6px',
        'border-radius: 6px',
        'border: 1px solid rgba(255,255,255,0.12)',
        'font-family: inherit',
        'font-size: 9px',
        'font-weight: 700',
        'letter-spacing: 0.06em',
        'cursor: pointer',
      ].join(';');
      sBtn.textContent = sm.label;
      sBtn.addEventListener('click', () => {
        this.activeTimeSpeed = sm.id;
        this.refreshTimeSpeedButtons();
        this.callbacks.onSetTimeSpeed(sm.id);
        sBtn.blur();
      });
      this.timeSpeedButtons.set(sm.id, sBtn);
      speedRow.appendChild(sBtn);
    }

    this.timeSlider = document.createElement('input');
    this.timeSlider.type = 'range';
    this.timeSlider.min = '0';
    this.timeSlider.max = '24';
    this.timeSlider.step = '0.05';
    this.timeSlider.value = '10.5';
    this.timeSlider.style.cssText = 'width: 100%; accent-color: #ffcb8c; cursor: pointer;';
    this.timeSlider.addEventListener('pointerdown', () => {
      this.isDraggingTimeSlider = true;
    });
    this.timeSlider.addEventListener('pointerup', () => {
      this.isDraggingTimeSlider = false;
      this.timeSlider.blur();
    });
    this.timeSlider.addEventListener('input', () => {
      this.callbacks.onSetTimeHours(parseFloat(this.timeSlider.value));
    });

    const presetRow = document.createElement('div');
    presetRow.style.cssText = 'display: grid; grid-template-columns: repeat(4, 1fr); gap: 3px;';
    const quickHours: { label: string; hour: number }[] = [
      { label: '10:30', hour: 10.5 },
      { label: 'Gold', hour: 17.75 },
      { label: 'Vice', hour: 18.9 },
      { label: 'Night', hour: 21.5 },
    ];
    for (const qh of quickHours) {
      const pBtn = document.createElement('button');
      pBtn.type = 'button';
      pBtn.style.cssText = [
        'padding: 4px 4px',
        'border-radius: 5px',
        'border: 1px solid rgba(255,255,255,0.12)',
        'background: rgba(255,255,255,0.05)',
        'color: rgba(255,255,255,0.78)',
        'font-family: inherit',
        'font-size: 9px',
        'font-weight: 600',
        'cursor: pointer',
      ].join(';');
      pBtn.textContent = qh.label;
      pBtn.addEventListener('click', () => {
        this.timeSlider.value = String(qh.hour);
        this.callbacks.onSetTimeHours(qh.hour);
        pBtn.blur();
      });
      presetRow.appendChild(pBtn);
    }

    timeSection.appendChild(timeHeader);
    timeSection.appendChild(speedRow);
    timeSection.appendChild(this.timeSlider);
    timeSection.appendChild(presetRow);

    const bloomSection = document.createElement('div');
    bloomSection.style.cssText = 'display: flex; align-items: center; justify-content: space-between; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.09);';

    const bloomLabel = document.createElement('span');
    bloomLabel.style.cssText = 'font-size: 10px; font-weight: 600; letter-spacing: 0.1em; color: rgba(255,255,255,0.52); text-transform: uppercase;';
    bloomLabel.textContent = 'Bloom';

    this.bloomToggleBtn = document.createElement('button');
    this.bloomToggleBtn.type = 'button';
    this.bloomToggleBtn.style.cssText = [
      'padding: 4px 10px',
      'border-radius: 6px',
      'border: 1px solid rgba(255,255,255,0.12)',
      'font-family: inherit',
      'font-size: 10px',
      'font-weight: 600',
      'cursor: pointer',
    ].join(';');
    this.bloomToggleBtn.addEventListener('click', () => {
      this.bloomEnabled = !this.bloomEnabled;
      this.refreshBloomButton();
      this.callbacks.onToggleBloom(this.bloomEnabled);
      this.bloomToggleBtn.blur();
    });
    this.refreshBloomButton();
    bloomSection.appendChild(bloomLabel);
    bloomSection.appendChild(this.bloomToggleBtn);

    const rainSection = document.createElement('div');
    rainSection.style.cssText = 'display: flex; align-items: center; justify-content: space-between; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.09);';
    const rainLabel = document.createElement('span');
    rainLabel.style.cssText = 'font-size: 10px; font-weight: 600; letter-spacing: 0.1em; color: rgba(255,255,255,0.52); text-transform: uppercase;';
    rainLabel.textContent = 'Wet / Rain';

    this.rainToggleBtn = document.createElement('button');
    this.rainToggleBtn.type = 'button';
    this.rainToggleBtn.style.cssText = [
      'padding: 4px 10px',
      'border-radius: 6px',
      'border: 1px solid rgba(255,255,255,0.12)',
      'font-family: inherit',
      'font-size: 10px',
      'font-weight: 600',
      'cursor: pointer',
    ].join(';');
    this.rainToggleBtn.addEventListener('click', () => {
      this.rainEnabled = !this.rainEnabled;
      this.refreshRainButton();
      this.callbacks.onToggleRain(this.rainEnabled);
      this.rainToggleBtn.blur();
    });
    this.refreshRainButton();
    rainSection.appendChild(rainLabel);
    rainSection.appendChild(this.rainToggleBtn);

    this.garageDrawer.appendChild(carsList);
    this.garageDrawer.appendChild(paintSection);
    this.garageDrawer.appendChild(timeSection);
    this.garageDrawer.appendChild(bloomSection);
    this.garageDrawer.appendChild(rainSection);

    garageContainer.appendChild(this.garageToggleBtn);
    garageContainer.appendChild(this.garageDrawer);
    topRow.appendChild(garageContainer);

    // === BOTTOM ROW ===
    const bottomRow = document.createElement('div');
    bottomRow.style.cssText = 'display: flex; justify-content: space-between; align-items: flex-end; gap: 16px;';

    this.controlsHint = document.createElement('div');
    this.controlsHint.style.cssText = [
      'padding: 7px 12px',
      'border-radius: 8px',
      'background: rgba(10, 14, 22, 0.42)',
      'backdrop-filter: blur(8px)',
      '-webkit-backdrop-filter: blur(8px)',
      'border: 1px solid rgba(255, 255, 255, 0.08)',
      'color: rgba(255, 255, 255, 0.56)',
      'font-size: 10px',
      'letter-spacing: 0.06em',
    ].join(';');
    this.setCameraLabel('Dynamic Chase');

    const telemetryCluster = document.createElement('div');
    telemetryCluster.style.cssText = [
      'display: flex',
      'flex-direction: column',
      'gap: 8px',
      'padding: 12px 18px 11px',
      'border-radius: 12px',
      'background: rgba(10, 14, 22, 0.58)',
      'backdrop-filter: blur(14px)',
      '-webkit-backdrop-filter: blur(14px)',
      'border: 1px solid rgba(255, 255, 255, 0.12)',
      'box-shadow: 0 10px 30px rgba(0, 0, 0, 0.34)',
      'font-variant-numeric: tabular-nums',
      'pointer-events: auto',
    ].join(';');

    const telemetryTop = document.createElement('div');
    telemetryTop.style.cssText = 'display: flex; align-items: baseline; gap: 16px;';

    const fpsGroup = document.createElement('div');
    fpsGroup.style.cssText = 'display: flex; align-items: baseline; gap: 5px; cursor: help;';
    fpsGroup.title =
      'unlockFPS note: Browser requestAnimationFrame locks to your display refresh rate (60/120/180Hz). Frame render time is optimized under 5ms.';

    this.fpsValueEl = document.createElement('span');
    this.fpsValueEl.style.cssText = 'color: rgba(255, 255, 255, 0.84); font-size: 15px; font-weight: 600;';
    this.fpsValueEl.textContent = '60';

    const fpsLabel = document.createElement('span');
    fpsLabel.style.cssText = 'color: rgba(255, 255, 255, 0.45); font-size: 10px; font-weight: 600; letter-spacing: 0.14em;';
    fpsLabel.textContent = 'FPS';

    fpsGroup.appendChild(this.fpsValueEl);
    fpsGroup.appendChild(fpsLabel);

    const divider1 = document.createElement('div');
    divider1.style.cssText = 'width: 1px; height: 22px; align-self: center; background: rgba(255, 255, 255, 0.14);';

    const gearGroup = document.createElement('div');
    gearGroup.style.cssText = 'display: flex; align-items: baseline; gap: 4px;';

    this.gearValueEl = document.createElement('span');
    this.gearValueEl.style.cssText = [
      'color: #ffcb8c',
      'font-size: 20px',
      'font-weight: 700',
      'min-width: 16px',
      'text-align: center',
      'line-height: 1',
    ].join(';');
    this.gearValueEl.textContent = 'N';

    gearGroup.appendChild(this.gearValueEl);

    const divider2 = document.createElement('div');
    divider2.style.cssText = 'width: 1px; height: 22px; align-self: center; background: rgba(255, 255, 255, 0.14);';

    const speedGroup = document.createElement('div');
    speedGroup.style.cssText = 'display: flex; align-items: baseline; gap: 6px;';

    this.speedValueEl = document.createElement('span');
    this.speedValueEl.style.cssText = [
      'color: rgba(255, 248, 238, 0.98)',
      'font-size: 30px',
      'font-weight: 700',
      'line-height: 1',
      'min-width: 52px',
      'text-align: right',
    ].join(';');
    this.speedValueEl.textContent = '0';

    const speedLabel = document.createElement('span');
    speedLabel.style.cssText = 'color: rgba(255, 203, 140, 0.78); font-size: 11px; font-weight: 700; letter-spacing: 0.16em;';
    speedLabel.textContent = 'KM/H';

    speedGroup.appendChild(this.speedValueEl);
    speedGroup.appendChild(speedLabel);

    telemetryTop.appendChild(fpsGroup);
    telemetryTop.appendChild(divider1);
    telemetryTop.appendChild(gearGroup);
    telemetryTop.appendChild(divider2);
    telemetryTop.appendChild(speedGroup);

    const rpmTrack = document.createElement('div');
    rpmTrack.style.cssText = [
      'width: 100%',
      'height: 3px',
      'border-radius: 999px',
      'background: rgba(255, 255, 255, 0.10)',
      'overflow: hidden',
    ].join(';');

    this.rpmFillEl = document.createElement('div');
    this.rpmFillEl.style.cssText = [
      'width: 6%',
      'height: 100%',
      'border-radius: 999px',
      'background: linear-gradient(90deg, #ffcb8c 0%, #ff7a3d 75%, #ff293b 100%)',
      'box-shadow: 0 0 10px rgba(255, 168, 92, 0.75)',
      'transition: width 45ms linear',
    ].join(';');

    rpmTrack.appendChild(this.rpmFillEl);

    // Shift Lights row (8 LEDs: green -> yellow -> red, flashing at limiter)
    const shiftLedRow = document.createElement('div');
    shiftLedRow.style.cssText = 'display:flex;justify-content:center;gap:4px;margin-bottom:4px;';
    for (let i = 0; i < 8; i++) {
      const led = document.createElement('div');
      led.style.cssText =
        'width:12px;height:4px;border-radius:2px;background:rgba(255,255,255,0.12);transition:background 40ms linear;';
      shiftLedRow.appendChild(led);
      this.shiftLeds.push(led);
    }

    // SVG Radial RPM Arc Gauge with ticks, redline zone & sweeping needle
    const svgNS = 'http://www.w3.org/2000/svg';
    const rpmSvg = document.createElementNS(svgNS, 'svg');
    rpmSvg.setAttribute('viewBox', '0 0 180 100');
    rpmSvg.style.cssText = 'width:176px;height:94px;display:block;margin:0 auto 2px auto;';

    const baseArc = document.createElementNS(svgNS, 'path');
    baseArc.setAttribute('d', 'M 20 88 A 70 70 0 0 1 160 88');
    baseArc.setAttribute('fill', 'none');
    baseArc.setAttribute('stroke', 'rgba(255,255,255,0.14)');
    baseArc.setAttribute('stroke-width', '8');
    baseArc.setAttribute('stroke-linecap', 'round');
    rpmSvg.appendChild(baseArc);

    const redArc = document.createElementNS(svgNS, 'path');
    redArc.setAttribute('d', 'M 142 40 A 70 70 0 0 1 160 88');
    redArc.setAttribute('fill', 'none');
    redArc.setAttribute('stroke', 'rgba(255,48,58,0.75)');
    redArc.setAttribute('stroke-width', '8');
    redArc.setAttribute('stroke-linecap', 'round');
    rpmSvg.appendChild(redArc);

    this.rpmArcEl = document.createElementNS(svgNS, 'path');
    this.rpmArcEl.setAttribute('d', 'M 20 88 A 70 70 0 0 1 160 88');
    this.rpmArcEl.setAttribute('fill', 'none');
    this.rpmArcEl.setAttribute('stroke', '#ffcb8c');
    this.rpmArcEl.setAttribute('stroke-width', '6');
    this.rpmArcEl.setAttribute('stroke-linecap', 'round');
    this.rpmArcEl.setAttribute('stroke-dasharray', '220');
    this.rpmArcEl.setAttribute('stroke-dashoffset', '220');
    rpmSvg.appendChild(this.rpmArcEl);

    // Tick numbers 0..8
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI + (i / 8) * Math.PI;
      const tx = 90 + Math.cos(a) * 53;
      const ty = 88 + Math.sin(a) * 53;
      const lbl = document.createElementNS(svgNS, 'text');
      lbl.setAttribute('x', tx.toFixed(1));
      lbl.setAttribute('y', ty.toFixed(1));
      lbl.setAttribute('fill', i >= 7 ? '#ff5b69' : 'rgba(255,255,255,0.62)');
      lbl.setAttribute('font-size', '9');
      lbl.setAttribute('font-weight', '700');
      lbl.setAttribute('text-anchor', 'middle');
      lbl.setAttribute('dominant-baseline', 'middle');
      lbl.textContent = String(i);
      rpmSvg.appendChild(lbl);
    }

    this.rpmNeedleEl = document.createElementNS(svgNS, 'line');
    this.rpmNeedleEl.setAttribute('x1', '90');
    this.rpmNeedleEl.setAttribute('y1', '88');
    this.rpmNeedleEl.setAttribute('x2', '24');
    this.rpmNeedleEl.setAttribute('y2', '88');
    this.rpmNeedleEl.setAttribute('stroke', '#fff6e8');
    this.rpmNeedleEl.setAttribute('stroke-width', '2.4');
    this.rpmNeedleEl.setAttribute('stroke-linecap', 'round');
    rpmSvg.appendChild(this.rpmNeedleEl);

    const pivot = document.createElementNS(svgNS, 'circle');
    pivot.setAttribute('cx', '90');
    pivot.setAttribute('cy', '88');
    pivot.setAttribute('r', '5');
    pivot.setAttribute('fill', '#ffcb8c');
    rpmSvg.appendChild(pivot);

    telemetryCluster.appendChild(shiftLedRow);
    telemetryCluster.appendChild(rpmSvg);
    telemetryCluster.appendChild(telemetryTop);
    telemetryCluster.appendChild(rpmTrack);

    bottomRow.appendChild(this.controlsHint);
    bottomRow.appendChild(telemetryCluster);

    this.uiLayer.appendChild(topRow);
    this.uiLayer.appendChild(bottomRow);
    this.root.appendChild(this.uiLayer);

    // F3 Route Debug Overlay (hidden by default)
    this.debugPanel = document.createElement('div');
    this.debugPanel.style.cssText = [
      'position: fixed',
      'left: 26px',
      'bottom: 66px',
      'display: none',
      'flex-direction: column',
      'gap: 4px',
      'min-width: 250px',
      'padding: 11px 14px',
      'border-radius: 10px',
      'background: rgba(10, 14, 22, 0.80)',
      'border: 1px solid rgba(255, 203, 140, 0.35)',
      'backdrop-filter: blur(10px)',
      'font-family: ui-monospace, SFMono-Regular, Menlo, monospace',
      'font-size: 11px',
      'color: #edf1f7',
      'pointer-events: none',
      'z-index: 25',
    ].join(';');

    const dbgTitle = document.createElement('div');
    dbgTitle.textContent = 'PASSO SERA · ROUTE DEBUG [F3]';
    dbgTitle.style.cssText =
      'font-size: 10px; font-weight: 700; letter-spacing: 0.14em; color: #ffcb8c; margin-bottom: 4px;';
    this.debugPanel.appendChild(dbgTitle);

    const makeRow = (label: string): HTMLSpanElement => {
      const row = document.createElement('div');
      row.style.cssText = 'display: flex; justify-content: space-between; gap: 16px;';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      lbl.style.color = 'rgba(237, 241, 247, 0.58)';
      const val = document.createElement('span');
      val.textContent = '—';
      val.style.fontWeight = '600';
      row.append(lbl, val);
      this.debugPanel.appendChild(row);
      return val;
    };

    this.debugRows = {
      dist: makeRow('Distance'),
      stage: makeRow('Stage'),
      elev: makeRow('Elevation'),
      grad: makeRow('Gradient'),
      curv: makeRow('Curvature'),
    };
    this.root.appendChild(this.debugPanel);

    container.appendChild(this.root);

    this.setActiveCar('bmw_m4', CAR_SPECS.bmw_m4.defaultColor);
    this.refreshTimeSpeedButtons();

    this.handleResizeBound = this.resizeSpeedLinesCanvas.bind(this);
    window.addEventListener('resize', this.handleResizeBound);
  }

  public isTitleActive(): boolean {
    return !this.titleDismissed;
  }

  public dismissTitleScreen(): void {
    if (this.titleDismissed) return;
    this.titleDismissed = true;
    this.titleOverlay.style.opacity = '0';
    this.titleOverlay.style.pointerEvents = 'none';
    this.callbacks.onStartDrive();
  }

  public toggleDebugOverlay(): void {
    this.debugVisible = !this.debugVisible;
    this.debugPanel.style.display = this.debugVisible ? 'flex' : 'none';
  }

  public updateDebugOverlay(
    distanceMeters: number,
    stageId: number,
    stageName: string,
    elevationMeters: number,
    gradientRatio: number,
    curvatureRadPerM: number
  ): void {
    if (!this.debugVisible) return;
    this.debugRows.dist.textContent = `${distanceMeters.toFixed(1)} m / 24,000 m`;
    this.debugRows.stage.textContent = `${stageId}/6 · ${stageName}`;
    this.debugRows.elev.textContent = `${elevationMeters.toFixed(1)} m`;
    const gradPct = gradientRatio * 100;
    this.debugRows.grad.textContent = `${gradPct >= 0 ? '+' : ''}${gradPct.toFixed(1)}%`;
    this.debugRows.curv.textContent = `${curvatureRadPerM >= 0 ? '+' : ''}${curvatureRadPerM.toFixed(4)} rad/m`;
  }

  public setPhotoMode(enabled: boolean): void {
    this.photoMode = enabled;
    this.uiLayer.style.opacity = enabled ? '0' : '1';
    this.uiLayer.style.pointerEvents = enabled ? 'none' : '';
    if (enabled) {
      this.clearSpeedLines();
    }
  }

  public setCameraLabel(label: string): void {
    this.controlsHint.textContent = `WASD Drive · SPACE Drift · C ${label} · H Lights · M Audio · P Photo · R Reset`;
  }

  public setMutedState(muted: boolean): void {
    this.audioMuted = muted;
    this.muteBtn.textContent = this.audioMuted ? 'SOUND OFF' : 'SOUND ON';
    this.muteBtn.style.color = this.audioMuted
      ? 'rgba(255, 255, 255, 0.45)'
      : 'rgba(255, 203, 140, 0.92)';
    this.muteBtn.style.borderColor = this.audioMuted
      ? 'rgba(255, 255, 255, 0.1)'
      : 'rgba(255, 203, 140, 0.35)';
  }

  public setActiveCar(carId: CarId, colorHex: number): void {
    this.activeCarId = carId;
    this.activeColorHex = colorHex;
    this.updateToggleLabel();

    for (const [id, btn] of this.carButtons.entries()) {
      const selected = id === carId;
      btn.style.background = selected ? 'rgba(255, 203, 140, 0.14)' : 'rgba(255, 255, 255, 0.04)';
      btn.style.borderColor = selected ? 'rgba(255, 203, 140, 0.45)' : 'transparent';
    }

    this.rebuildSwatches();
  }

  public updateTelemetry(
    fps: number,
    speedKmh: number,
    gear: GearLabel,
    rpmNormalized: number,
    distanceKm: number,
    biomeName: string,
    timeHours: number,
    driftScore: number,
    driftCombo: number,
    driftActive: boolean,
    elapsedSeconds: number
  ): void {
    const roundedFps = Math.max(0, Math.round(fps));
    if (roundedFps !== this.lastDisplayedFps) {
      this.lastDisplayedFps = roundedFps;
      this.fpsValueEl.textContent = String(roundedFps);
    }

    const absSpeedKmh = Math.abs(speedKmh);
    const roundedSpeed = Math.max(0, Math.round(absSpeedKmh));
    if (roundedSpeed !== this.lastDisplayedSpeed) {
      this.lastDisplayedSpeed = roundedSpeed;
      this.speedValueEl.textContent = String(roundedSpeed);
    }

    if (gear !== this.lastDisplayedGear) {
      this.lastDisplayedGear = gear;
      this.gearValueEl.textContent = gear;
      this.gearValueEl.style.color = gear === 'R' ? '#ff5b69' : '#ffcb8c';
    }

    const rpmPct = Math.round(Math.max(4, Math.min(100, rpmNormalized * 100)));
    if (rpmPct !== this.lastDisplayedRpmPct) {
      this.lastDisplayedRpmPct = rpmPct;
      this.rpmFillEl.style.width = `${rpmPct}%`;
    }

    // Update radial SVG RPM arc & sweeping needle (0..1 -> PI..2PI)
    const clampedRpm = Math.max(0, Math.min(1, rpmNormalized));
    const dashOffset = 220 * (1 - clampedRpm);
    this.rpmArcEl.setAttribute('stroke-dashoffset', dashOffset.toFixed(1));
    this.rpmArcEl.setAttribute('stroke', clampedRpm > 0.88 ? '#ff293b' : '#ffcb8c');

    const needleAngle = Math.PI + clampedRpm * Math.PI;
    const nx = 90 + Math.cos(needleAngle) * 62;
    const ny = 88 + Math.sin(needleAngle) * 62;
    this.rpmNeedleEl.setAttribute('x2', nx.toFixed(1));
    this.rpmNeedleEl.setAttribute('y2', ny.toFixed(1));

    // Shift lights LEDs (green -> yellow -> red, flashing at limiter)
    const onLimiterFlash = rpmNormalized >= 0.98 && Math.sin(elapsedSeconds * 34) > 0;
    for (let i = 0; i < this.shiftLeds.length; i++) {
      const thr = 0.45 + (i / this.shiftLeds.length) * 0.52;
      const lit = onLimiterFlash || rpmNormalized >= thr;
      const col =
        onLimiterFlash
          ? '#ff293b'
          : i < 3
            ? '#40c057'
            : i < 6
              ? '#fcc419'
              : '#ff293b';
      this.shiftLeds[i].style.background = lit ? col : 'rgba(255,255,255,0.12)';
      this.shiftLeds[i].style.boxShadow = lit ? `0 0 6px ${col}` : 'none';
    }

    const distStr = `${Math.max(0, distanceKm).toFixed(2)} KM`;
    if (distStr !== this.lastDisplayedDistStr) {
      this.lastDisplayedDistStr = distStr;
      this.distanceEl.textContent = distStr;
    }

    if (biomeName !== this.lastDisplayedBiomeStr) {
      this.lastDisplayedBiomeStr = biomeName;
      this.biomeBadgeEl.textContent = biomeName;
    }

    const clockStr = formatClock12(timeHours);
    if (clockStr !== this.lastDisplayedClockStr) {
      this.lastDisplayedClockStr = clockStr;
      this.clockBadgeEl.textContent = clockStr;
      this.timeReadoutEl.textContent = clockStr;
    }
    if (!this.isDraggingTimeSlider) {
      this.timeSlider.value = timeHours.toFixed(2);
    }

    if (driftActive && driftScore >= 5) {
      this.driftBanner.style.opacity = '1';
      this.driftScoreEl.textContent = `+${Math.round(driftScore)}`;
      this.driftComboEl.textContent = `x${driftCombo}`;
    } else {
      this.driftBanner.style.opacity = '0';
    }

    if (!this.photoMode && absSpeedKmh > 160) {
      this.drawSpeedLines(absSpeedKmh, elapsedSeconds);
    } else if (!this.speedLinesCleared) {
      this.clearSpeedLines();
    }
  }

  public dispose(): void {
    window.removeEventListener('resize', this.handleResizeBound);
    if (this.speedLinesCanvas.parentElement) {
      this.speedLinesCanvas.parentElement.removeChild(this.speedLinesCanvas);
    }
    if (this.root.parentElement) {
      this.root.parentElement.removeChild(this.root);
    }
  }

  private resizeSpeedLinesCanvas(): void {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.speedLinesCanvas.width = Math.floor(w * 0.5);
    this.speedLinesCanvas.height = Math.floor(h * 0.5);
    this.speedLinesCleared = true;
  }

  private clearSpeedLines(): void {
    this.speedLinesCtx.clearRect(0, 0, this.speedLinesCanvas.width, this.speedLinesCanvas.height);
    this.speedLinesCleared = true;
  }

  private drawSpeedLines(speedKmh: number, elapsedSeconds: number): void {
    const ctx = this.speedLinesCtx;
    const w = this.speedLinesCanvas.width;
    const h = this.speedLinesCanvas.height;
    ctx.clearRect(0, 0, w, h);
    this.speedLinesCleared = false;

    const intensity = Math.min(1, (speedKmh - 160) / 65);
    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxR = Math.hypot(cx, cy);

    const streakCount = 34;
    ctx.lineCap = 'round';

    for (let i = 0; i < streakCount; i++) {
      const baseAngle = (i / streakCount) * Math.PI * 2;
      const jitter = Math.sin(i * 19.7 + Math.floor(elapsedSeconds * 24) * 3.1) * 0.04;
      const angle = baseAngle + jitter;

      const phase = (elapsedSeconds * 3.6 + i * 0.37) % 1;
      const rInner = maxR * (0.58 + phase * 0.16);
      const rOuter = maxR * (0.86 + phase * 0.22);

      const alpha = intensity * (0.14 + 0.18 * Math.sin(phase * Math.PI));
      ctx.strokeStyle = `rgba(255, 240, 220, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 1.2 + intensity * 1.4;

      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * rInner, cy + Math.sin(angle) * rInner);
      ctx.lineTo(cx + Math.cos(angle) * rOuter, cy + Math.sin(angle) * rOuter);
      ctx.stroke();
    }
  }

  private updateToggleLabel(): void {
    const spec = CAR_SPECS[this.activeCarId];
    const arrow = this.garageOpen ? '▴' : '▾';
    this.garageToggleText.textContent = `${spec.brand} ${spec.name} ${arrow}`;
  }

  private rebuildSwatches(): void {
    while (this.swatchRow.firstChild) {
      this.swatchRow.removeChild(this.swatchRow.firstChild);
    }
    const swatches = CAR_SPECS[this.activeCarId].swatches;
    for (const swatch of swatches) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.title = swatch.name;
      const cssHex = `#${swatch.hex.toString(16).padStart(6, '0')}`;
      const selected = swatch.hex === this.activeColorHex;
      dot.style.cssText = [
        'width: 18px',
        'height: 18px',
        'border-radius: 50%',
        `background: ${cssHex}`,
        selected
          ? 'border: 2px solid #ffcb8c; transform: scale(1.12)'
          : 'border: 1.5px solid rgba(255,255,255,0.35)',
        'cursor: pointer',
        'padding: 0',
      ].join(';');
      dot.addEventListener('click', () => {
        this.activeColorHex = swatch.hex;
        this.rebuildSwatches();
        this.callbacks.onSelectColor(swatch.hex);
        dot.blur();
      });
      this.swatchRow.appendChild(dot);
    }
  }

  private refreshTimeSpeedButtons(): void {
    for (const [mode, btn] of this.timeSpeedButtons.entries()) {
      const selected = mode === this.activeTimeSpeed;
      btn.style.background = selected ? 'rgba(255, 203, 140, 0.22)' : 'rgba(255, 255, 255, 0.05)';
      btn.style.color = selected ? '#ffdfb3' : 'rgba(255, 255, 255, 0.65)';
      btn.style.borderColor = selected ? 'rgba(255, 203, 140, 0.5)' : 'rgba(255, 255, 255, 0.12)';
    }
  }

  public setBloomState(enabled: boolean): void {
    this.bloomEnabled = enabled;
    this.refreshBloomButton();
  }

  private refreshBloomButton(): void {
    this.bloomToggleBtn.textContent = this.bloomEnabled ? 'On' : 'Off';
    this.bloomToggleBtn.style.background = this.bloomEnabled
      ? 'rgba(255, 203, 140, 0.22)'
      : 'rgba(255, 255, 255, 0.05)';
    this.bloomToggleBtn.style.color = this.bloomEnabled
      ? '#ffdfb3'
      : 'rgba(255, 255, 255, 0.72)';
    this.bloomToggleBtn.style.borderColor = this.bloomEnabled
      ? 'rgba(255, 203, 140, 0.5)'
      : 'rgba(255, 255, 255, 0.12)';
  }

  private refreshRainButton(): void {
    this.rainToggleBtn.textContent = this.rainEnabled ? 'Wet' : 'Dry';
    this.rainToggleBtn.style.background = this.rainEnabled
      ? 'rgba(130, 198, 255, 0.24)'
      : 'rgba(255, 255, 255, 0.05)';
    this.rainToggleBtn.style.color = this.rainEnabled
      ? '#d8eeff'
      : 'rgba(255, 255, 255, 0.72)';
    this.rainToggleBtn.style.borderColor = this.rainEnabled
      ? 'rgba(130, 198, 255, 0.55)'
      : 'rgba(255, 255, 255, 0.12)';
  }
}

function formatClock12(hours24: number): string {
  const wrapped = ((hours24 % 24) + 24) % 24;
  const totalMinutes = Math.floor(wrapped * 60);
  const h24 = Math.floor(totalMinutes / 60) % 24;
  const mins = totalMinutes % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${period}`;
}
