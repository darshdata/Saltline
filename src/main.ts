import * as THREE from 'three';
import './ui/styles.css';
import { Renderer } from './core/Renderer';
import { QUALITY } from './core/quality';
import { GameLoop } from './core/GameLoop';
import { InputManager } from './core/InputManager';
import { HighwaySpline } from './world/HighwaySpline';
import { RoadMesh } from './world/RoadMesh';
import { Terrain } from './world/Terrain';
import { Ocean } from './world/Ocean';
import { SkyAndLighting } from './world/SkyAndLighting';
import { Props } from './world/Props';
import { Traffic } from './world/Traffic';
import { Pedestrians } from './world/Pedestrians';
import { BeachTown } from './world/BeachTown';
import { MountainBackdrop } from './world/MountainBackdrop';
import { DriftVFX, VehicleModel, CAR_SPECS, CarId } from './vehicle/VehicleModel';
import { CAR_HANDLING_CONFIGS } from './vehicle/carConfigs';
import { VehiclePhysics } from './vehicle/VehiclePhysics';
import { ChaseCamera } from './vehicle/ChaseCamera';
import { VehicleAudio } from './vehicle/VehicleAudio';
import { getCarAudioProfile } from './vehicle/audioProfiles';
import { Ambience } from './audio/Ambience';
import { HUD } from './ui/HUD';
import { GarageOverlay } from './ui/GarageOverlay';
import { GameMenus } from './ui/GameMenus';
import { MiniMap } from './ui/MiniMap';
import { SettingsOverlay, loadSettings } from './ui/SettingsOverlay';
import { GameOverlays } from './ui/Overlays';
import { UISounds } from './ui/UISounds';
import { DebugLayersPanel } from './ui/DebugLayers';
import { TuningPanel } from './ui/TuningPanel';
import { TelemetryOverlay } from './ui/TelemetryOverlay';
import { AudioDebugPanel } from './ui/AudioDebugPanel';
import {
  AIDifficulty,
  formatRaceTime,
  GameStateManager,
  getTargetForSelection,
  StageSelection,
} from './game/GameState';
import { RaceAI } from './game/RaceAI';
import { GhostCar } from './game/GhostCar';
import { PlayerStateMachine } from './game/PlayerState';
import { PlayerCharacter } from './player/PlayerCharacter';

function bootstrap(): void {
  const appContainer = document.getElementById('app');
  if (!appContainer) {
    throw new Error('Missing #app mount element.');
  }

  // Graceful WebGL support check
  try {
    const testCanvas = document.createElement('canvas');
    const gl = testCanvas.getContext('webgl2') || testCanvas.getContext('webgl');
    if (!gl) throw new Error('WebGL unavailable');
  } catch {
    appContainer.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:center;height:100vh;background:#090d16;color:#edf1f7;font-family:system-ui,sans-serif;text-align:center;padding:24px;"><div><h1 style="letter-spacing:0.15em;">SALTLINE</h1><p style="opacity:0.75;">WebGL is not supported or disabled in this browser. Enable hardware acceleration and reload.</p></div></div>';
    return;
  }

  const uiSounds = new UISounds();
  const userSettings = loadSettings();
  uiSounds.setVolume(userSettings.sfxVolume * userSettings.masterVolume);

  const renderer = new Renderer({
    container: appContainer,
  });
  const input = new InputManager();

  const skyAndLighting = new SkyAndLighting({
    scene: renderer.scene,
    webgl: renderer.webgl,
    initialHour: 10.5, // 10:30 AM Sunny Morning
  });

  // Infinite bidirectional procedural coastal highway (250m chunks, [-3..+8] active)
  const spline = new HighwaySpline();

  const maxAnisotropy = Math.min(renderer.webgl.capabilities.getMaxAnisotropy(), QUALITY.maxAnisotropy);
  const road = new RoadMesh({
    scene: renderer.scene,
    spline,
    anisotropy: maxAnisotropy,
  });

  const terrain = new Terrain({
    scene: renderer.scene,
    spline,
  });

  const ocean = new Ocean({
    scene: renderer.scene,
    sunDirection: skyAndLighting.currentSunDir,
    coastTexture: terrain.coastTexture,
  });
  ocean.syncCoastWindow(terrain.coastWindowMinZ, terrain.coastWindowMaxZ, terrain.coastWindowCenterX);

  const props = new Props({
    scene: renderer.scene,
    spline,
    terrain,
  });

  const pedestrians = new Pedestrians({
    scene: renderer.scene,
    spline,
    terrain,
  });

  const beachTown = new BeachTown({
    scene: renderer.scene,
    spline,
    terrain,
  });
  const mountainBackdrop = new MountainBackdrop(renderer.scene);

  const traffic = new Traffic({
    scene: renderer.scene,
    spline,
    count: 14,
  });

  const vehicleModel = new VehicleModel('bmw_m4');
  const playerChar = new PlayerCharacter(renderer.scene);
  const playerSM = new PlayerStateMachine('Driving');
  const onFootHintEl = document.createElement('div');
  onFootHintEl.style.cssText =
    'position:fixed;bottom:26px;left:50%;transform:translateX(-50%);padding:8px 16px;border-radius:10px;' +
    'background:rgba(10,14,22,0.82);border:1px solid rgba(255,255,255,0.18);color:#f1f5f9;' +
    'font-family:Inter,system-ui,sans-serif;font-size:12px;font-weight:700;letter-spacing:0.08em;' +
    'pointer-events:none;z-index:44;display:none;backdrop-filter:blur(8px);';
  appContainer.appendChild(onFootHintEl);
  let onFootFlashHint = '';
  let onFootFlashTimer = 0;
  let shiftHeld = false;
  const onFootKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') shiftHeld = true;
    if (e.repeat) return;
    if (e.code === 'KeyF' && playerSM.mode === 'OnFoot') {
      playerChar.toggleFlashlight();
    }
    if (e.code === 'KeyE' && (gameState.state === 'racing' || gameState.mode === 'free_drive') && !garageOpen && !photoMode) {
      if (playerSM.mode === 'Driving' && vehiclePhysics.manualTransmission) return;
      const dist = playerChar.position.distanceTo(vehiclePhysics.position);
      const res = playerSM.tryInteract({
        distToCarM: dist,
        carSpeedKmh: vehiclePhysics.speed * 3.6,
        isSwimming: playerChar.isSwimming,
        isJumping: playerChar.isJumping,
      });
      if (res.changed) {
        if (playerSM.mode === 'ExitingCar') {
          playerChar.spawnBesideCar(vehiclePhysics.position, vehiclePhysics.quaternion, terrain, vehiclePhysics.currentStage.id);
          playerChar.setVisible(true);
        }
      } else if (res.hint) {
        onFootFlashHint = res.hint;
        onFootFlashTimer = 2.0;
      }
    }
  };
  const onFootKeyUp = (e: KeyboardEvent) => {
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') shiftHeld = false;
  };
  window.addEventListener('keydown', onFootKeyDown);
  window.addEventListener('keyup', onFootKeyUp);
  renderer.scene.add(vehicleModel.root);

  const driftVFX = new DriftVFX(renderer.scene);
  const vehiclePhysics = new VehiclePhysics({ spline, terrain });
  const chaseCamera = new ChaseCamera();
  const vehicleAudio = new VehicleAudio();
  const ambience = new Ambience();

  const gameState = new GameStateManager();
  const raceAI = new RaceAI(renderer.scene, spline);
  const ghostCar = new GhostCar(renderer.scene, spline);
  const miniMap = new MiniMap(appContainer);
  const overlays = new GameOverlays(
    appContainer,
    (t, b, s) => input.setTouchInput(t, b, s, 0),
    () => {
      renderer.render();
      const link = document.createElement('a');
      link.download = `saltline-passo-sera-${Date.now()}.png`;
      link.href = renderer.webgl.domElement.toDataURL('image/png');
      link.click();
    },
    () => uiSounds.playClick()
  );
  overlays.setLoadingProgress(40, 'BUILDING PASSO SERA TERRAIN...');

  const settingsOverlay = new SettingsOverlay(appContainer, userSettings, {
    onChange: (s) => {
      vehiclePhysics.assists.abs = s.assists.abs;
      vehiclePhysics.assists.tcs = s.assists.tcs;
      vehiclePhysics.assists.esc = s.assists.esc;
      vehiclePhysics.assists.steerAssist = s.assists.steerAssist;
      uiSounds.setVolume(s.sfxVolume * s.masterVolume);
      vehicleAudio.setBusVolumes({
        master: s.masterVolume,
        engine: s.engineVolume,
        effects: s.effectsVolume,
        ambience: s.ambienceVolume,
      });
      ambience.setVolume(s.ambienceVolume * s.masterVolume);
      hud.setBloomState(renderer.isBloomEnabled());
    },
    onClose: () => uiSounds.playClick(),
  });
  vehiclePhysics.assists.abs = userSettings.assists.abs;
  vehiclePhysics.assists.tcs = userSettings.assists.tcs;
  vehiclePhysics.assists.esc = userSettings.assists.esc;
  vehiclePhysics.assists.steerAssist = userSettings.assists.steerAssist;

  let lastShownStageId = 0;
  let lastCountdownNum = -1;

  const debugLayers = new DebugLayersPanel(appContainer, [
    { label: 'Sky Dome', initial: true, onToggle: (v) => { skyAndLighting.skyMesh.visible = v; } },
    { label: 'Ocean', initial: true, onToggle: (v) => { ocean.mesh.visible = v; ocean.farMesh.visible = v; } },
    { label: 'Terrain', initial: true, onToggle: (v) => { terrain.setVisible(v); } },
    { label: 'Terrain Wireframe', initial: false, onToggle: (v) => { terrain.setWireframe(v); } },
    { label: 'Mountain Backdrop', initial: true, onToggle: (v) => { mountainBackdrop.setVisible(v); } },
    { label: 'Props / Trees / Rocks', initial: true, onToggle: (v) => { props.setVisible(v); } },
    { label: 'Traffic', initial: true, onToggle: (v) => { traffic.setVisible(v); } },
    { label: 'Post-Processing', initial: true, onToggle: (v) => { renderer.setPostProcessingEnabled(v); } },
    { label: 'Bloom Pass', initial: renderer.isBloomEnabled(), onToggle: (v) => { renderer.setBloomEnabled(v); } },
  ]);

  const tuningPanel = new TuningPanel(appContainer);
  const telemetryOverlay = new TelemetryOverlay(appContainer);
  const audioDebugPanel = new AudioDebugPanel(appContainer, vehicleAudio);
  vehicleAudio.setBusVolumes({
    master: userSettings.masterVolume,
    engine: userSettings.engineVolume,
    effects: userSettings.effectsVolume,
    ambience: userSettings.ambienceVolume,
  });

  // Startup self-check: verify camera far plane > sky dome & no non-finite transforms/lights
  {
    const skyRadius = 2200;
    if (renderer.camera.far <= skyRadius) {
      console.error(`[SALTLINE] Sky dome radius (${skyRadius}) >= camera.far (${renderer.camera.far}) — dome clipping possible!`);
    }
    const sunDir = skyAndLighting.currentSunDir;
    if (!Number.isFinite(sunDir.x) || !Number.isFinite(sunDir.y) || !Number.isFinite(sunDir.z)) {
      console.error('[SALTLINE] Non-finite sun direction detected:', sunDir);
    }
    renderer.scene.traverse((obj) => {
      if (!Number.isFinite(obj.position.x) || !Number.isFinite(obj.position.y) || !Number.isFinite(obj.position.z)) {
        console.error('[SALTLINE] Non-finite scene object position:', obj.name || obj.type, obj.position);
      }
    });
  }
  const oppDistsScratch: number[] = [0, 0, 0, 0, 0];
  let prevPlayerPosRank = 6;
  let stageEndDistance = 24000;
  let nextSplitDist = 500;
  let runSplits: { distance: number; delta: number | null }[] = [];

  vehicleModel.root.position.copy(vehiclePhysics.position);
  vehicleModel.root.quaternion.copy(vehiclePhysics.quaternion);
  chaseCamera.snapToTarget(vehiclePhysics.position, vehiclePhysics.quaternion);
  renderer.focusShadowsOn(vehiclePhysics.position);

  let lastStreamedChunk = Number.NaN;
  const syncWorldChunks = (centerChunk: number): void => {
    if (centerChunk === lastStreamedChunk) return;
    lastStreamedChunk = centerChunk;
    spline.ensureChunksAround(centerChunk, 3, 8);
    road.ensureChunksAround(centerChunk, 3, 8);
    terrain.ensureChunksAround(centerChunk, 3, 8);
    props.ensureChunksAround(centerChunk, 3, 8);
    pedestrians.ensureChunksAround(centerChunk, 3, 8);
    ocean.syncCoastWindow(
      terrain.coastWindowMinZ,
      terrain.coastWindowMaxZ,
      terrain.coastWindowCenterX
    );
  };
  syncWorldChunks(vehiclePhysics.currentChunkIndex);

  const syncWorldLighting = (): void => {
    renderer.setSunDirection(skyAndLighting.currentSunDir);
    ocean.applyLightingState(skyAndLighting.oceanState);
    props.setNightFactor(skyAndLighting.nightFactor);
    beachTown.setNightFactor(skyAndLighting.nightFactor);
    traffic.setNightFactor(skyAndLighting.nightFactor);
    vehicleModel.setNightBeamFactor(skyAndLighting.nightFactor);
  };

  skyAndLighting.setTimeHours(10.5, renderer.sunLight, true);
  syncWorldLighting();

  let activeDriftScore = 0;
  let driftDuration = 0;
  let driftCombo = 1;
  let driftGraceTimer = 0;
  let driftActive = false;

  let photoMode = false;
  let rainEnabled = false;
  let wetFactor = 0;
  let manualHeadlightOverride: boolean | null = null;

  const applySelectedCar = (carId: CarId): void => {
    const cfg = CAR_HANDLING_CONFIGS[carId];
    vehicleModel.setCar(carId);
    vehiclePhysics.setCarConfig(cfg);
    vehicleAudio.applySoundProfile(cfg.soundProfile);
    vehicleAudio.setCarAudioProfile(getCarAudioProfile(carId));
    chaseCamera.setCarOffsets(cfg.cameraOffsets);
    hud.setActiveCar(carId, CAR_SPECS[carId].defaultColor);
    garageOverlay.syncActiveCar(carId, CAR_SPECS[carId].defaultColor);
  };

  let garageOpen = false;
  let prevStateBeforeGarage: typeof gameState.state = 'menu';

  const startEvent = (stage: StageSelection, difficulty: AIDifficulty): void => {
    vehicleAudio.unlock();
    gameState.stage = stage;
    gameState.difficulty = difficulty;
    const target = getTargetForSelection(stage);
    stageEndDistance = target.endDistance;
    const spawnS = Math.max(12, target.startDistance + 12);

    // Move car cleanly to stage start
    vehiclePhysics.distanceAlongRoad = spawnS;
    vehiclePhysics.reset(false);
    // Re-position strictly at stage start + 12m
    const sp = new THREE.Vector3();
    const st = new THREE.Vector3();
    const sr = new THREE.Vector3();
    const sn = new THREE.Vector3();
    spline.sampleAtDistance(spawnS, sp, st, sr, sn);
    vehiclePhysics.position.copy(sp).addScaledVector(sr, gameState.mode === 'race' ? 2.6 : 0);
    vehiclePhysics.prevPosition.copy(vehiclePhysics.position);
    vehiclePhysics.distanceAlongRoad = spawnS;
    vehiclePhysics.currentChunkIndex = Math.max(0, Math.min(95, Math.floor(spawnS / 250)));
    syncWorldChunks(vehiclePhysics.currentChunkIndex);
    chaseCamera.setTitleShowcase(false);
    chaseCamera.setGarageTurntable(false);
    chaseCamera.snapToTarget(vehiclePhysics.position, vehiclePhysics.quaternion);

    gameState.raceTime = 0;
    gameState.activeDriftPoints = 0;
    gameState.overtakeCount = 0;
    gameState.collisionCount = 0;
    runSplits = [];
    nextSplitDist = spawnS + 500;
    prevPlayerPosRank = 6;
    resetDriftState();
    hud.dismissTitleScreen();

    if (gameState.mode === 'race') {
      traffic.setVisible(false);
      ghostCar.hide();
      raceAI.setActive(true);
      raceAI.setupGrid(spawnS, difficulty);
      gameState.state = 'countdown';
      gameState.countdownTimer = 3.2;
      gameMenus.setState('countdown');
      miniMap.setVisible(true);
    } else if (gameState.mode === 'time_trial') {
      traffic.setVisible(false);
      raceAI.setActive(false);
      ghostCar.startRun(gameState.getBestGhost(stage));
      gameState.state = 'countdown';
      gameState.countdownTimer = 3.2;
      gameMenus.setState('countdown');
      miniMap.setVisible(true);
    } else {
      traffic.setVisible(true);
      traffic.resetAround(spawnS);
      raceAI.setActive(false);
      ghostCar.hide();
      gameState.state = 'racing';
      gameMenus.setState('racing');
      miniMap.setVisible(true);
    }
  };

  const gameMenus = new GameMenus(appContainer, {
    onSelectMode: (mode) => {
      gameState.mode = mode;
      if (mode === 'free_drive') {
        startEvent('full', gameState.difficulty);
      } else {
        gameState.state = 'select';
        gameMenus.setState('select');
      }
    },
    onStartStage: (stage, difficulty) => {
      startEvent(stage, difficulty);
    },
    onOpenGarage: () => {
      prevStateBeforeGarage = gameState.state;
      garageOpen = true;
      garageOverlay.setOpen(true);
      gameMenus.setState('garage');
      chaseCamera.setGarageTurntable(true);
    },
    onOpenSettings: () => settingsOverlay.setOpen(true),
    onOpenCredits: () => overlays.setCreditsOpen(true),
    onUIClick: () => uiSounds.playClick(),
    onResume: () => {
      gameState.state = 'racing';
      gameMenus.setState('racing');
    },
    onRestart: () => {
      startEvent(gameState.stage, gameState.difficulty);
    },
    onQuitToMenu: () => {
      garageOpen = false;
      garageOverlay.setOpen(false);
      chaseCamera.setGarageTurntable(false);
      chaseCamera.setTitleShowcase(true);
      raceAI.setActive(false);
      ghostCar.hide();
      miniMap.setVisible(false);
      gameState.state = 'menu';
      gameMenus.setState('menu');
    },
    onNextStage: (nextStage) => {
      startEvent(nextStage, gameState.difficulty);
    },
    getUnlockedStages: () => gameState.save.unlockedStages,
    getBestTime: (sel) => gameState.getBestTime(sel),
    getPoints: () => gameState.save.points,
  });

  const garageOverlay = new GarageOverlay(appContainer, {
    onSelectCar: (carId) => {
      applySelectedCar(carId);
    },
    onSelectColor: (hex) => {
      vehicleModel.setPaintColor(hex);
      hud.setActiveCar(vehicleModel.getCurrentCarId(), hex);
    },
    onClose: () => {
      garageOpen = false;
      chaseCamera.setGarageTurntable(false);
      gameState.state = prevStateBeforeGarage;
      gameMenus.setState(prevStateBeforeGarage);
    },
  });

  const hud = new HUD(appContainer, {
    onStartDrive: () => {
      vehicleAudio.unlock();
      chaseCamera.setTitleShowcase(false);
    },
    onSelectCar: (carId) => {
      applySelectedCar(carId);
    },
    onSelectColor: (hex) => {
      vehicleModel.setPaintColor(hex);
      garageOverlay.syncActiveCar(vehicleModel.getCurrentCarId(), hex);
    },
    onSetTimeHours: (hour) => {
      skyAndLighting.setTimeHours(hour, renderer.sunLight, true);
      syncWorldLighting();
    },
    onSetTimeSpeed: (mode) => {
      skyAndLighting.setSpeedMode(mode);
    },
    onToggleBloom: (enabled) => {
      renderer.setBloomEnabled(enabled);
    },
    onToggleRain: (enabled) => {
      rainEnabled = enabled;
    },
    onToggleMute: () => {
      const m = vehicleAudio.toggleMuted();
      ambience.setMuted(m);
      return m;
    },
  });
  hud.setBloomState(renderer.isBloomEnabled());
  // Hide legacy title overlay in favor of GameMenus Main Menu
  hud.dismissTitleScreen();
  chaseCamera.setTitleShowcase(true);
  gameMenus.setState('menu');

  // Precompile all active shaders during the loading screen to avoid first-frame hitches
  overlays.setLoadingProgress(82, 'COMPILING SHADERS...');
  try {
    renderer.webgl.compile(renderer.scene, renderer.camera);
  } catch {
    // Non-fatal fallback; browser will compile lazily
  }
  overlays.setLoadingProgress(100, 'READY');

  const interpPos = new THREE.Vector3();
  const interpQuat = new THREE.Quaternion();
  const collisionImpulse = new THREE.Vector3();
  const collisionContact = new THREE.Vector3();
  let elapsedTime = 0;
  let totalDrivenMeters = 0;

  const resetDriftState = (): void => {
    activeDriftScore = 0;
    driftDuration = 0;
    driftCombo = 1;
    driftGraceTimer = 0;
    driftActive = false;
  };

  const loop = new GameLoop({
    onFixedUpdate: (dt) => {
      input.update(dt);

      if (hud.isTitleActive() && input.state.raw.forward) {
        hud.dismissTitleScreen();
      }

      if (!hud.isTitleActive() && input.consumeAction('photoMode')) {
        photoMode = !photoMode;
        chaseCamera.setPhotoMode(photoMode);
        hud.setPhotoMode(photoMode);
        overlays.setPhotoBarVisible(photoMode);
      }

      if (input.consumeAction('mute')) {
        const m = vehicleAudio.toggleMuted();
        ambience.setMuted(m);
        hud.setMutedState(m);
      }

      if (input.consumeAction('debugToggle')) {
        hud.toggleDebugOverlay();
      }

      if (input.consumeAction('debugLayersToggle')) {
        debugLayers.toggle();
      }

      if (input.consumeAction('tuningToggle')) {
        tuningPanel.toggle();
      }

      if (input.consumeAction('telemetryToggle')) {
        telemetryOverlay.toggle();
      }
      if (input.consumeAction('audioDebugToggle')) {
        audioDebugPanel.toggle();
      }

      if (input.consumeAction('propAuditToggle')) {
        const totalChunks = props.getActiveChunkCount();
        const audit = props.auditFloatingProps();
        console.info(
          `[SALTLINE] F4 Prop Grounding: checked=${audit.checked}, violations(>0.3m)=${audit.violations} across ${totalChunks} active chunks.`
        );
        overlays.showStageCard(
          vehiclePhysics.currentStage.id,
          `PROP CHECK · ${audit.violations} FLOATING`,
          `${audit.checked} props checked across ${totalChunks} chunks`
        );
      }

      if (input.consumeAction('pauseToggle')) {
        if (gameState.state === 'racing') {
          gameState.state = 'paused';
          gameMenus.setState('paused');
        } else if (gameState.state === 'paused') {
          gameState.state = 'racing';
          gameMenus.setState('racing');
        }
      }

      if (!hud.isTitleActive() && input.consumeAction('garageToggle')) {
        garageOpen = garageOverlay.toggle();
        chaseCamera.setGarageTurntable(garageOpen);
        if (garageOpen) {
          prevStateBeforeGarage = gameState.state;
          gameState.state = 'garage';
          gameMenus.setState('garage');
        } else {
          gameState.state = prevStateBeforeGarage;
          gameMenus.setState(prevStateBeforeGarage);
        }
      }

      if (gameState.state === 'countdown') {
        gameState.countdownTimer -= dt;
        const c = Math.ceil(gameState.countdownTimer);
        if (c !== lastCountdownNum) {
          lastCountdownNum = c;
          uiSounds.playCountdownTone(c <= 0);
        }
        gameMenus.setCountdownText(c > 0 ? String(c) : 'GO!');
        raceAI.update(dt, vehiclePhysics.distanceAlongRoad, 0, false);
        if (gameState.countdownTimer <= 0) {
          lastCountdownNum = -1;
          gameState.state = 'racing';
          gameMenus.setState('racing');
        }
        return;
      }

      if (photoMode || garageOpen || gameState.state !== 'racing') {
        return;
      }

      if (input.consumeAction('reset')) {
        vehiclePhysics.reset();
        syncWorldChunks(vehiclePhysics.currentChunkIndex);
        traffic.resetAround(vehiclePhysics.distanceAlongRoad);
        resetDriftState();
        chaseCamera.snapToTarget(vehiclePhysics.position, vehiclePhysics.quaternion);
      }
      if (input.consumeAction('cameraCycle')) {
        chaseCamera.cycleMode();
        hud.setCameraLabel(chaseCamera.getModeLabel());
      }
      if (input.consumeAction('headlights')) {
        const nextState = !vehicleModel.areHeadlightsOn();
        manualHeadlightOverride = nextState;
        vehicleModel.setHeadlights(nextState);
      }
      if (input.consumeAction('shiftUp')) {
        vehiclePhysics.shiftUp();
      }
      if (input.consumeAction('shiftDown')) {
        vehiclePhysics.shiftDown();
      }
      if (input.consumeAction('toggleTransmission')) {
        vehiclePhysics.toggleManualTransmission();
        vehicleAudio.playTestBeep();
      }

      if (gameState.mode === 'free_drive') {
        const honk = traffic.update(
          dt,
          vehiclePhysics.distanceAlongRoad,
          vehiclePhysics.position,
          vehiclePhysics.velocity
        );
        if (honk) {
          vehicleAudio.playExhaustPop(0.3);
        }
      }
      if (playerSM.mode === 'OnFoot' || playerSM.mode === 'ExitingCar') {
        playerChar.update(
          dt,
          elapsedTime,
          {
            forward: input.state.raw.forward,
            backward: input.state.raw.backward,
            left: input.state.raw.left,
            right: input.state.raw.right,
            run: shiftHeld,
            jump: input.state.raw.handbrake,
          },
          terrain,
          vehiclePhysics.currentStage.id,
          vehiclePhysics.position
        );
      } else {
        vehiclePhysics.setWetness(wetFactor);
        vehiclePhysics.step(dt, input.state);
      }
      if (playerSM.update(dt)) {
        playerChar.setVisible(playerSM.mode === 'OnFoot');
      }
      totalDrivenMeters += Math.abs(vehiclePhysics.speed) * dt;
      if (vehiclePhysics.impactIntensity > 0.25) {
        vehicleAudio.playSoftThud(vehiclePhysics.impactIntensity);
        gameState.collisionCount++;
      }

      // Advance race timer, AI, Ghost & splits
      if (gameState.mode !== 'free_drive') {
        gameState.raceTime += dt;
        if (gameState.mode === 'race') {
          raceAI.update(dt, vehiclePhysics.distanceAlongRoad, vehiclePhysics.speed, true);
          const standings = raceAI.getStandings(vehiclePhysics.distanceAlongRoad);
          if (standings.playerPosition < prevPlayerPosRank) {
            gameState.overtakeCount += prevPlayerPosRank - standings.playerPosition;
          }
          prevPlayerPosRank = standings.playerPosition;
          const aiHit = raceAI.resolvePlayerCollision(vehiclePhysics.position, collisionImpulse);
          if (aiHit > 0) {
            vehiclePhysics.applyCollisionImpulse(collisionImpulse);
            vehicleAudio.playSoftThud(aiHit);
            gameState.collisionCount++;
          }
        } else if (gameState.mode === 'time_trial') {
          ghostCar.update(dt, gameState.raceTime, vehiclePhysics.distanceAlongRoad, 0);
          if (vehiclePhysics.distanceAlongRoad >= nextSplitDist) {
            runSplits.push({ distance: nextSplitDist, delta: null });
            nextSplitDist += 500;
          }
        }

        // Check stage finish line crossing
        if (vehiclePhysics.distanceAlongRoad >= stageEndDistance - 8) {
          const finalPos =
            gameState.mode === 'race'
              ? raceAI.getStandings(vehiclePhysics.distanceAlongRoad).playerPosition
              : 1;
          const res = gameState.completeRun(
            gameState.raceTime,
            finalPos,
            runSplits,
            gameState.mode === 'time_trial' ? ghostCar.getRecordedGhost() : undefined
          );
          gameMenus.showResults(res);
          gameMenus.setState('results');
          miniMap.setVisible(false);
          return;
        }
      }

      // Stream bidirectional chunks around player with hysteresis
      syncWorldChunks(vehiclePhysics.currentChunkIndex);

      const pedResult = pedestrians.update(dt, vehiclePhysics.position, vehiclePhysics.speed);
      if (pedResult.impactIntensity > 0) {
        vehiclePhysics.triggerImpactJolt(pedResult.impactIntensity);
        vehicleAudio.playSoftThud(pedResult.impactIntensity);
      }

      if (manualHeadlightOverride === null) {
        const autoLights = skyAndLighting.nightFactor > 0.35;
        if (vehicleModel.areHeadlightsOn() !== autoLights) {
          vehicleModel.setHeadlights(autoLights);
        }
      }

      const impact =
        gameState.mode === 'free_drive'
          ? traffic.resolvePlayerCollision(
              vehiclePhysics.position,
              vehiclePhysics.velocity,
              collisionImpulse,
              collisionContact,
              vehiclePhysics.distanceAlongRoad
            )
          : 0;
      if (impact > 0) {
        vehiclePhysics.applyCollisionImpulse(collisionImpulse);
        vehiclePhysics.triggerImpactJolt(impact);
        vehicleAudio.playSoftThud(Math.min(1, 0.4 + impact * 0.6));
        driftVFX.emitSparks(collisionContact, Math.round(6 + impact * 12));
        if (impact > 0.35) {
          gameState.collisionCount++;
          overlays.showStageCard(
            vehiclePhysics.currentStage.id,
            'COLLISION',
            'Traffic impact — hazard lights active'
          );
        }
      }

      if (vehiclePhysics.guardrailScrapeIntensity > 0.1) {
        driftVFX.emitSparks(vehiclePhysics.guardrailScrapePos, 2);
      }

      const isDriftingNow =
        vehiclePhysics.driftIntensity > 0.24 && Math.abs(vehiclePhysics.speed) > 7;
      if (isDriftingNow) {
        driftActive = true;
        driftGraceTimer = 0.65;
        driftDuration += dt;
        driftCombo = driftDuration > 4.0 ? 3 : driftDuration > 1.8 ? 2 : 1;
        activeDriftScore +=
          vehiclePhysics.driftIntensity * Math.abs(vehiclePhysics.speed) * 4.5 * driftCombo * dt;
        gameState.activeDriftPoints +=
          vehiclePhysics.driftIntensity * Math.abs(vehiclePhysics.speed) * 1.2 * dt;
      } else if (driftActive) {
        driftGraceTimer -= dt;
        if (driftGraceTimer <= 0) {
          driftActive = false;
          activeDriftScore = 0;
          driftDuration = 0;
          driftCombo = 1;
        }
      }
    },

    onRender: (alpha, frameDt, fps) => {
      if (!photoMode) {
        elapsedTime += frameDt;
      }

      const renderAlpha = photoMode || hud.isTitleActive() ? 1 : alpha;
      interpPos.lerpVectors(vehiclePhysics.prevPosition, vehiclePhysics.position, renderAlpha);
      interpQuat.slerpQuaternions(
        vehiclePhysics.prevQuaternion,
        vehiclePhysics.quaternion,
        renderAlpha
      );

      vehicleModel.root.position.copy(interpPos);
      vehicleModel.root.quaternion.copy(interpQuat);
      vehicleModel.updateWheelAndBodyPose(
        vehiclePhysics.steeringAngle,
        vehiclePhysics.wheelSpinAngle,
        vehiclePhysics.pitch,
        vehiclePhysics.roll,
        vehiclePhysics.wheelBumpOffsets
      );
      vehicleModel.setBraking(vehiclePhysics.braking);
      vehicleModel.setCockpitVisible(chaseCamera.getMode() === 'cockpit' && !photoMode && !garageOpen);
      vehicleModel.updateCockpitAndHeat(
        vehiclePhysics.speed * 3.6,
        vehiclePhysics.gear,
        vehiclePhysics.rpmNormalized,
        vehiclePhysics.braking,
        frameDt
      );

      if (!photoMode && !hud.isTitleActive()) {
        driftVFX.update(
          frameDt,
          interpPos,
          interpQuat,
          vehicleModel.getCurrentSpec(),
          vehiclePhysics.driftIntensity
        );
      }

      if (playerSM.mode === 'OnFoot') {
        playerChar.updateCamera(renderer.camera, terrain, frameDt);
      } else {
        chaseCamera.update(
          renderer.camera,
          interpPos,
          interpQuat,
          vehiclePhysics.speed,
          input.state.steering,
          vehiclePhysics.slipAngle,
          frameDt,
          vehiclePhysics.cameraJoltY,
          input.state.raw.lookBehind,
          vehiclePhysics.inTunnel,
          (x, z) => terrain.heightAt(x, z)
        );
      }

      if (onFootFlashTimer > 0) onFootFlashTimer = Math.max(0, onFootFlashTimer - frameDt);
      if (onFootFlashTimer > 0) {
        onFootHintEl.textContent = onFootFlashHint;
        onFootHintEl.style.display = 'block';
      } else if (playerSM.mode === 'OnFoot') {
        const dCar = playerChar.position.distanceTo(vehiclePhysics.position);
        onFootHintEl.textContent =
          dCar <= 3.2
            ? 'Press E to enter car'
            : `${playerChar.isSwimming ? 'SWIMMING' : 'ON FOOT'} · Car ${dCar.toFixed(0)}m · WASD Move · Shift Run · Space Jump · F Light`;
        onFootHintEl.style.display = 'block';
      } else if (vehiclePhysics.launchHudMessage) {
        const bestStr =
          vehiclePhysics.bestZeroToHundredSec !== null
            ? ` · BEST 0-100: ${vehiclePhysics.bestZeroToHundredSec.toFixed(2)}s`
            : '';
        onFootHintEl.textContent = `${vehiclePhysics.launchHudMessage}${bestStr}`;
        onFootHintEl.style.display = 'block';
      } else {
        onFootHintEl.style.display = 'none';
      }

      vehicleAudio.update({
        rpmNormalized: vehiclePhysics.rpmNormalized,
        throttle: hud.isTitleActive() || photoMode || garageOpen ? 0 : input.state.throttle,
        brake: hud.isTitleActive() || photoMode || garageOpen ? 0 : input.state.brake,
        speedMetersPerSec: hud.isTitleActive() || photoMode || garageOpen ? 0 : vehiclePhysics.speed,
        driftIntensity: hud.isTitleActive() || photoMode || garageOpen ? 0 : vehiclePhysics.driftIntensity,
        surfaceRumble: hud.isTitleActive() || photoMode || garageOpen ? 0 : vehiclePhysics.surfaceRumble,
        inTunnel: vehiclePhysics.inTunnel,
        justShifted: vehiclePhysics.justShifted,
        throttleLiftPop: vehiclePhysics.throttleLiftPop,
        onLimiter: vehiclePhysics.onLimiter,
        downshiftBlip: vehiclePhysics.downshiftBlip,
      });

      const mistyWeight = vehiclePhysics.routeBiomeWeights[0] * 0.65 + vehiclePhysics.routeBiomeWeights[1] * 0.35;
      skyAndLighting.update(
        renderer.camera.position,
        photoMode ? 0 : frameDt,
        elapsedTime,
        renderer.sunLight,
        mistyWeight,
        vehiclePhysics.routeBiomeWeights,
        vehiclePhysics.inTunnel,
        renderer.camera,
        vehiclePhysics.currentStage.id
      );
      terrain.setAtmosphere(skyAndLighting.distantHazeColor);
      syncWorldLighting();

      const stageId = vehiclePhysics.currentStage.id;
      ocean.setWaveScale(stageId === 1 ? 0.14 : stageId >= 5 ? 1.0 : 0.45);
      ocean.update(elapsedTime, interpPos);
      const coastStrength = stageId >= 5 ? 1.0 : stageId === 1 ? 0.22 : 0.0;
      const distToShore = Math.max(0, Math.abs(interpPos.y) * 1.8);
      ambience.update(elapsedTime, coastStrength, distToShore, vehiclePhysics.inTunnel);
      props.update(elapsedTime);
      beachTown.update(elapsedTime, vehiclePhysics.distanceAlongRoad);
      mountainBackdrop.update(renderer.camera.position, stageId);
      renderer.focusShadowsOn(playerSM.mode === 'OnFoot' ? playerChar.position : interpPos);
      if (QUALITY.cubeReflections && chaseCamera.getMode() !== 'cockpit') {
        vehicleModel.updateLiveReflections(renderer.webgl, renderer.scene);
      }

      const drivenKm = vehiclePhysics.distanceAlongRoad / 1000;
      const stageLabel = `${vehiclePhysics.currentStage.id}/6 · ${vehiclePhysics.currentStage.name}`;

      // Stage Intro Card + Accent Sync when entering a new stage
      if (gameState.state === 'racing' && vehiclePhysics.currentStage.id !== lastShownStageId) {
        lastShownStageId = vehiclePhysics.currentStage.id;
        overlays.showStageCard(
          vehiclePhysics.currentStage.id,
          vehiclePhysics.currentStage.name,
          vehiclePhysics.currentStage.subtitle
        );
      }

      // Wrong-way warning when reversing briskly down route
      overlays.setWrongWay(gameState.state === 'racing' && vehiclePhysics.speed < -5.5);

      if (vehiclePhysics.outOfBounds) {
        const rem = Math.max(0.1, 3.0 - vehiclePhysics.outOfBoundsTimer).toFixed(1);
        overlays.showStageCard(
          vehiclePhysics.currentStage.id,
          'OUT OF BOUNDS',
          `Returning to road in ${rem}s`
        );
      }

      if (gameState.state === 'racing' || gameState.state === 'countdown') {
        if (gameState.mode === 'race') {
          const st = raceAI.getStandings(vehiclePhysics.distanceAlongRoad);
          for (let i = 0; i < st.opponents.length; i++) oppDistsScratch[i] = st.opponents[i].distance;
          miniMap.update(
            vehiclePhysics.distanceAlongRoad,
            `P${st.playerPosition}/6 · ${formatRaceTime(gameState.raceTime)}`,
            oppDistsScratch,
            null
          );
        } else if (gameState.mode === 'time_trial') {
          miniMap.update(
            vehiclePhysics.distanceAlongRoad,
            `TT · ${formatRaceTime(gameState.raceTime)}`,
            null,
            ghostCar.getCurrentDistance()
          );
        } else {
          miniMap.update(
            vehiclePhysics.distanceAlongRoad,
            `FREE DRIVE · ${drivenKm.toFixed(1)} KM`,
            null,
            null
          );
        }
      }

      telemetryOverlay.pushAndDraw({
        t: elapsedTime,
        steerIn: input.state.steering,
        steerDeg: (vehiclePhysics.steeringAngle * 180) / Math.PI,
        yawDegS: (vehiclePhysics.yawRate * 180) / Math.PI,
        latG: vehiclePhysics.lateralG,
        slipFDeg: vehiclePhysics.frontSlipAngleDeg,
        slipRDeg: vehiclePhysics.rearSlipAngleDeg,
        speedKmh: vehiclePhysics.speed * 3.6,
        suspY: vehiclePhysics.wheelBumpOffsets[0],
      });
      audioDebugPanel.draw();

      hud.updateTelemetry(
        fps,
        vehiclePhysics.speed * (userSettings.units === 'mph' ? 2.23694 : 3.6),
        vehiclePhysics.gear,
        vehiclePhysics.rpmNormalized,
        drivenKm,
        stageLabel,
        skyAndLighting.timeHours,
        activeDriftScore,
        driftCombo,
        driftActive,
        elapsedTime
      );
      hud.updateDebugOverlay(
        vehiclePhysics.distanceAlongRoad,
        vehiclePhysics.currentStage.id,
        vehiclePhysics.currentStage.name,
        vehiclePhysics.elevation,
        vehiclePhysics.gradient,
        vehiclePhysics.curvature
      );
      // Smoothly transition wet/dry road sheen & rain overlay
      const targetWet = rainEnabled ? 1 : 0;
      wetFactor += (targetWet - wetFactor) * Math.min(1, 1.8 * frameDt);
      road.setWetness(wetFactor);

      renderer.updatePostFX(
        elapsedTime,
        frameDt,
        vehiclePhysics.speed * 3.6,
        vehiclePhysics.routeBiomeWeights,
        wetFactor
      );
      renderer.render();
    },
  });

  loop.start();

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      loop.stop();
      chaseCamera.dispose();
      input.dispose();
      hud.dispose();
      garageOverlay.dispose();
      gameMenus.dispose();
      miniMap.dispose();
      overlays.dispose();
      settingsOverlay.dispose();
      debugLayers.dispose();
      tuningPanel.dispose();
      telemetryOverlay.dispose();
      audioDebugPanel.dispose();
      uiSounds.dispose();
      raceAI.dispose();
      ghostCar.dispose();
      vehicleAudio.dispose();
      ambience.dispose();
      driftVFX.dispose();
      vehicleModel.dispose();
      traffic.dispose();
      window.removeEventListener('keydown', onFootKeyDown);
      window.removeEventListener('keyup', onFootKeyUp);
      onFootHintEl.remove();
      playerChar.dispose(renderer.scene);
      pedestrians.dispose();
      beachTown.dispose();
      mountainBackdrop.dispose();
      props.dispose();
      ocean.dispose();
      terrain.dispose();
      road.dispose();
      spline.dispose();
      skyAndLighting.dispose();
      renderer.dispose();
    });
  }
}

try {
  bootstrap();
} catch (err) {
  const appContainer = document.getElementById('app');
  if (appContainer) {
    const message = err instanceof Error ? err.message : 'Unexpected runtime error';
    appContainer.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100vh;background:#090d16;color:#edf1f7;font-family:system-ui,sans-serif;text-align:center;padding:24px;"><div><h1 style="letter-spacing:0.15em;">SALTLINE</h1><p style="opacity:0.78;">Unable to start renderer: ${message}</p><button onclick="location.reload()" style="margin-top:12px;padding:10px 18px;border-radius:8px;border:none;background:#ffcb8c;color:#10141c;font-weight:700;cursor:pointer;">Reload</button></div></div>`;
  }
  console.error('[SALTLINE] Fatal bootstrap error:', err);
}
