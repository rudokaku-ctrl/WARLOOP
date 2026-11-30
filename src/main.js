(() => {
  'use strict';

  const { World, Renderer, Mesh, TouchControls, DesktopControls, ControlLayout, setupDisplay,
    fieldMesh, sceneMesh, slashMesh, impactMesh, dodgeDustMesh, firstEye, cameraFor, clamp, place, feedback, rules, V } = Warloop;
  const get = id => document.getElementById(id);
  const game = get('game');
  const field = get('field');
  const attack = get('attack');
  const guard = get('guard');
  const stick = get('stick');
  const settingsMenu = get('settingsMenu');
  const resumePC = get('resumePC');
  const pcResumePanel = get('pcResumePanel');
  const pcShortcuts = get('pcShortcuts');
  const sensitivity = get('mouseSensitivity');
  const sensitivityValue = get('mouseSensitivityValue');
  const notice = get('notice');
  const stats = get('stats');
  const floaters = get('floaters');
  const flashes = [];
  const dynamic = new Mesh();
  const slashes = [];
  const portrait = matchMedia('(orientation: portrait)');
  const coarsePointer = matchMedia('(pointer: coarse)');
  let mode = null;
  setupDisplay(() => mode ? mode === 'touch' : coarsePointer.matches);
  const states = {
    idle: '通常', charging: '溜め', windup: '予備動作', active: '攻撃判定', recovery: '攻撃硬直',
    guardSetup: '防御の構え', guard: '防御', guardRecovery: '防御硬直', cancelToAttack: '攻撃への切替',
    attackAbort: '攻撃中断', dodge: '回避', hitStagger: '被弾よろけ', blockStagger: '弾かれよろけ', dead: '終了',
  };
  const impactLabels = { fence: '柵', rock: '岩', boulder: '岩', step: '石段', wall: '壁',
    tower: '塔', wood: '木材', stone: '石材', block: '防御', hit: '命中' };
  const sounds = {
    armed: [[285, 174, 0.12, 0.12, 'triangle']],
    swing: [[148, 46, 0.12, 0.11, 'sawtooth']],
    hit: [[135, 52, 0.12, 0.19, 'triangle']],
    block: [[910, 375, 0.13, 0.12, 'triangle'], [1360, 795, 0.075, 0.045, 'sine']],
    wood: [[245, 91, 0.094, 0.17, 'triangle'], [510, 240, 0.055, 0.055, 'triangle']],
    stone: [[690, 306, 0.13, 0.12, 'triangle'], [1140, 625, 0.075, 0.052, 'sine']],
    heal: [[392, 523, 0.14, 0.14, 'sine'], [587, 784, 0.20, 0.14, 'sine', 0.11]],
  };
  let audio;
  function playSound(name) {
    if (audio?.state !== 'running') return;
    for (const [start, end, duration, volume, wave, delay = 0] of sounds[name]) {
      const time = audio.currentTime + delay;
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      tone.type = wave;
      tone.frequency.setValueAtTime(start, time);
      tone.frequency.exponentialRampToValueAtTime(end, time + duration);
      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(volume, time + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
      tone.connect(gain).connect(audio.destination);
      tone.start(time);
      tone.stop(time + duration);
    }
  }

  let noticeUntil = 0, hurtAt = -Infinity;
  const events = {
    notice(message) {
      notice.textContent = message;
      noticeUntil = performance.now() + 1100;
    },
    sound: playSound,
    damage(position, amount, type) {
      const element = document.createElement('span');
      element.className = `damage ${type}`;
      element.textContent = `−${amount}`;
      floaters.append(element);
      flashes.push({ element, position, type, at: performance.now() });
      if (type === 'hurt') {
        hurtAt = performance.now();
        playSound('hit');
      }
    },
  };

  let world = new World(true, events);
  let first = false, debug = false, running = false, renderer;
  try {
    renderer = new Renderer(field);
    renderer.setField(fieldMesh(world));
  } catch (error) {
    console.error(error);
    get('start').disabled = true;
    get('startPC').disabled = true;
    get('startHelp').textContent = 'WebGLを起動できません';
    return;
  }

  const layout = new ControlLayout(get('controlArea'), { attack, guard, move: get('moveZone') },
    get('layoutBar'));
  let yawDelta = 0, pitchDelta = 0;
  const actions = {
    attack(down) {
      if (down) return world.player.attackDown();
      world.player.attackUp();
    },
    flick(direction) { return world.player.attackFlick(direction); },
    guard(down, interrupted) {
      if (down) return world.player.guardDown();
      world.player.guardUp(interrupted);
    },
    guardState() { return world.player.state; },
    dodge(direction) { return world.player.dodge(direction, world.player.yaw + yawDelta); },
  };
  function look(dx, dy, scale) {
    yawDelta += dx * scale;
    pitchDelta -= dy * scale;
  }
  const touch = new TouchControls(game, stick, layout, {
    ...actions,
    look: (dx, dy) => look(dx, dy, 2.7 / Math.max(280, field.clientHeight)),
    stopMoving() { world.dashing = false; },
    actionLocked() { return world.player.staggered; },
  });
  const desktop = new DesktopControls(field, {
    ...actions,
    attack(down, direction, awaitCharge) {
      return down ? world.player.attackDown(direction, awaitCharge) : actions.attack(false);
    },
    confirmCharge() { return world.player.confirmCharge(); },
    selectCharge(direction) { return world.player.selectCharge(direction); },
    look(dx, dy) {
      look(dx, dy, 0.0028 * Number(sensitivity.value) / 100);
      const limit = 0.55 / Math.max(0.55, Math.hypot(yawDelta, pitchDelta));
      yawDelta *= limit;
      pitchDelta *= limit;
    },
    clearLook() { yawDelta = pitchDelta = 0; world.dashing = false; },
    camera: toggleCamera,
    escape() {
      if (mode !== 'pc' || !running) return false;
      openSettings();
      return true;
    },
    lock(locked, lost) {
      if (locked) resumePC.textContent = 'クリックして再開';
      if (lost) openSettings();
      else updateResume();
    },
    lockError() {
      resumePC.textContent = 'クリックしてカーソルを固定';
      updateResume();
    },
  });

  const mouseSettingsKey = 'warloop-mouse-sensitivity';
  try {
    const saved = localStorage.getItem(mouseSettingsKey);
    if (saved !== null) sensitivity.value = saved;
  } catch {}
  function updateSensitivity() {
    sensitivityValue.value = `${sensitivity.value}%`;
  }
  updateSensitivity();
  sensitivity.addEventListener('input', updateSensitivity);
  sensitivity.addEventListener('change', () => {
    try { localStorage.setItem(mouseSettingsKey, sensitivity.value); } catch {}
  });

  function updateResume() {
    pcResumePanel.hidden = !desktop.enabled || desktop.active;
    pcShortcuts.hidden = !desktop.active;
  }

  function syncInput() {
    game.classList.toggle('editing-layout', layout.editing);
    const playable = running && settingsMenu.hidden && !layout.editing && !document.hidden;
    const touchEnabled = mode === 'touch' && playable && !portrait.matches;
    if (!touchEnabled && touch.enabled) touch.reset();
    touch.enabled = touchEnabled;
    const desktopEnabled = mode === 'pc' && playable;
    if (!desktopEnabled && desktop.enabled) {
      desktop.enabled = false;
      desktop.release();
    }
    desktop.enabled = desktopEnabled;
    updateResume();
  }

  function restart(shield) {
    touch.reset();
    desktop.reset();
    desktop.nextSweep = 'left';
    yawDelta = pitchDelta = 0;
    world = new World(shield, events);
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (Audio) {
      audio ||= new Audio();
      audio.resume().catch(() => {});
    }
    running = true;
    syncInput();
    flashes.length = 0;
    floaters.replaceChildren();
    noticeUntil = 0;
    hurtAt = -Infinity;
    get('entry').hidden = true;
    get('end').hidden = true;
    get('equipment').textContent = world.player.shield ? '盾を外して再開' : '盾を装備して再開';
  }

  function start(controlMode) {
    mode = controlMode;
    game.dataset.mode = mode;
    if (mode === 'touch') layout.render();
    restart(get('withShield').checked);
    if (mode === 'pc') desktop.capture();
  }

  get('start').addEventListener('click', () => start('touch'));
  get('startPC').addEventListener('click', () => start('pc'));
  get('restart').addEventListener('click', () => {
    restart(world.player.shield);
    if (mode === 'pc') desktop.capture();
  });
  function toggleCamera() {
    first = !first;
    get('camera').textContent = first ? '一人称' : '三人称';
  }
  get('camera').addEventListener('click', toggleCamera);
  resumePC.addEventListener('click', () => desktop.capture());
  get('debug').addEventListener('click', event => {
    debug = !debug;
    event.currentTarget.setAttribute('aria-expanded', String(debug));
    get('lab').hidden = !debug;
    if (debug && mode === 'pc') {
      desktop.release();
      updateResume();
    }
  });
  get('test').addEventListener('click', () => world.armTest());
  get('spawnEnemy').addEventListener('click', () => world.spawnEnemy());
  get('clearEnemies').addEventListener('click', () => world.clearEnemies());
  get('equipment').addEventListener('click', () => restart(!world.player.shield));
  function openSettings() {
    settingsMenu.hidden = false;
    syncInput();
  }
  get('settings').addEventListener('click', openSettings);
  get('closeSettings').addEventListener('click', () => {
    settingsMenu.hidden = true;
    syncInput();
  });
  get('editControls').addEventListener('click', () => {
    layout.open();
    settingsMenu.hidden = true;
    syncInput();
  });
  get('cancelLayout').addEventListener('click', () => {
    layout.close(false);
    syncInput();
  });
  get('saveLayout').addEventListener('click', () => {
    if (!layout.close(true)) events.notice('端末に保存できませんでした');
    syncInput();
  });
  portrait.addEventListener('change', syncInput);
  document.addEventListener('visibilitychange', syncInput);

  function setMeter(name, value, max) {
    get(`${name}Bar`).style.transform = `scaleX(${value / max})`;
    get(`${name}Value`).textContent = Math.ceil(value);
  }

  function updateHud(now) {
    const player = world.player;
    setMeter('hp', player.hp, rules.maxHp);
    setMeter('st', player.stamina, rules.maxStamina);
    get('kills').textContent = world.kills;
    const state = player.state;
    const heldFor = player.chargeTime;
    const charging = heldFor !== null;
    const attacking = player.attacking;
    const guarding = player.guarding || player.preparingGuard;
    const released = state === 'windup' || state === 'active';
    const maxLevel = player.weapon.chargeAt.length - 1;
    const chargedLabel = player.chargeLevel === maxLevel ? '最大溜め' : `溜め ${player.chargeLevel + 1}`;
    attack.dataset.engaged = String(!layout.editing && attacking);
    guard.dataset.engaged = String(!layout.editing && (guarding || player.dodging));
    let attackLabel = 'フリックで攻撃';
    if (!layout.editing) {
      if (charging || (released && player.chargeLevel > 0)) attackLabel = chargedLabel;
      else if (state === 'cancelToAttack') attackLabel = '攻撃へ';
      else if (state === 'recovery' || state === 'attackAbort') attackLabel = '硬直';
      else if (attacking) attackLabel = '攻撃中';
    }
    attack.querySelector('.actionLabel').textContent = attackLabel;
    guard.querySelector('.actionLabel').textContent = layout.editing ? '長押しで防御' :
      state === 'guard' ? (player.shield ? '盾防御' : '剣防御') :
      state === 'guardSetup' ? '構え' : player.dodging ? '回避中' : '長押しで防御';
    const duration = player.weapon.chargeAt.at(-1);
    const chargeTime = heldFor ?? (released && player.chargeLevel ? player.releaseHold : 0);
    const chargeProgress = clamp(chargeTime / duration, 0, 1);
    attack.style.setProperty('--charge', `${layout.editing ? 0 : chargeProgress * 360}deg`);
    attack.style.setProperty('--threshold', `${player.weapon.chargeAt[1] / duration * 360}deg`);
    const red = 1 - clamp((now - hurtAt) / (feedback.hurtFade * 1000), 0, 1);
    game.style.setProperty('--hurt', String(red ** 1.5));
    stick.classList.toggle('dashing', world.dashing);
    const crosshair = get('crosshair');
    const aim = first ? [field.clientWidth * 0.5, field.clientHeight * 0.5]
      : renderer.project(place([0, 1.50 + 1.6 * Math.sin(player.pitch), -1.6 * Math.cos(player.pitch)], player));
    crosshair.hidden = !aim || state === 'dead';
    if (aim) {
      crosshair.style.left = `${aim[0]}px`;
      crosshair.style.top = `${aim[1]}px`;
    }
    if (now >= noticeUntil) notice.textContent = '';
    if (debug) {
      const lastImpact = world.impacts.at(-1);
      const coords = values => values.map(value => value.toFixed(2)).join(', ');
      const contact = lastImpact && world.clock - lastImpact.time <= 0.8
        ? `${impactLabels[lastImpact.obstacle] ?? impactLabels[lastImpact.kind]} (${coords(lastImpact.position)})` : '—';
      const stagger = actor => actor.staggered ? `${states[actor.state]} ${Math.max(0, actor.duration - actor.elapsed).toFixed(2)}s` : '—';
      stats.textContent = [
        `${states[state]}  |  ${player.shield ? '盾あり' : '剣のみ'}`,
        `溜め ${charging || released ? player.chargeLevel + 1 : '—'}  |  ST ${player.stamina.toFixed(1)}`,
        `キャンセル ${player.cancelUsed ? '使用済' : '未使用'}`,
        `攻撃判定 ${state === 'active' ? '発生中' : world.recentAttack.length ? '直前の軌跡' : '—'}` +
        (released ? ` 方向 ${{ left: '←', right: '→', up: '↑ 突き', down: '↓' }[player.attackDirection]}` : ''),
        `よろけ ${stagger(player)}  |  装置 ${world.test ? states[world.test.state] : '—'}`,
        `視点位置 (${coords(firstEye(world))})`,
        `防御成立 ${player.didBlock ? '済' : '—'}  |  接触・演出 ${contact}`,
        `${world.speed.toFixed(2)} m/s  |  ${world.grounded ? '接地' : '空中'}${world.dashing ? '・ダッシュ' : ''}`,
        `自動ジャンプ ${world.jumpPath ? '軌道あり' : world.jumpProbe?.hit ? '障害物を検出' : '—'}`,
      ].join('\n');
      get('enemyStats').textContent = world.enemies.map(enemy =>
        `敵 ${enemy.id}  ${states[enemy.state]}  HP ${Math.ceil(enemy.hp)}  ST ${Math.ceil(enemy.stamina)}  ` +
        `キャンセル ${enemy.cancelUsed ? '済' : '未'}${enemy.didBlock ? ' 防御成立' : ''}` +
        (enemy.staggered ? ` ${Math.max(0, enemy.duration - enemy.elapsed).toFixed(2)}s` : '')).join('\n');
    }
    for (let index = flashes.length - 1; index >= 0; index--) {
      const flash = flashes[index];
      const progress = (now - flash.at) / 980;
      if (progress >= 1) {
        flash.element.remove();
        flashes.splice(index, 1);
        continue;
      }
      const point = flash.type === 'hurt'
        ? [field.clientWidth * 0.51, field.clientHeight * 0.45 - 34 * progress]
        : renderer.project([flash.position[0], flash.position[1] + 2.18 + 0.71 * progress, flash.position[2]]);
      flash.element.hidden = !point;
      if (point) {
        flash.element.style.transform = `translate(${point[0]}px,${point[1]}px) translate(-50%,-50%)`;
        flash.element.style.opacity = String(1 - Math.max(0, progress - 0.48) / 0.52);
      }
    }
  }

  const step = 1 / 120;
  let previous = performance.now(), accumulator = 0;
  function frame(now) {
    const active = touch.enabled || desktop.active;
    const input = mode === 'pc' ? desktop : touch;
    if (active) {
      const elapsed = (now - previous) / 1000;
      accumulator += Math.min(elapsed, 0.083);
      if (accumulator >= step) {
        const player = world.player;
        const turnLimit = 12 * clamp(elapsed, step, 1 / 60);
        const fraction = mode === 'pc' ? turnLimit / Math.max(turnLimit, Math.hypot(yawDelta, pitchDelta)) : 1;
        const yaw = yawDelta * fraction, pitch = pitchDelta * fraction;
        player.yaw = (player.yaw + yaw) % (Math.PI * 2);
        player.pitch = clamp(player.pitch + pitch, -0.77, 0.80);
        yawDelta -= yaw;
        pitchDelta -= pitch;
      }
      while (accumulator >= step) {
        world.tick(step, input.axes);
        if (world.player.staggered) input.interruptActions();
        accumulator -= step;
      }
      if (world.player.state === 'dead') {
        running = false;
        syncInput();
      }
    } else {
      accumulator = 0;
      yawDelta = pitchDelta = 0;
    }
    if (world.player.state === 'dead') {
      const dt = Math.min(0.083, (now - previous) / 1000);
      if (!active) world.clock += dt;
      world.advanceDefeat(world.player, dt);
      get('end').hidden = world.player.elapsed < 0.72;
    }
    previous = now;
    const { eye, pitch, roll } = cameraFor(world, first);
    const shake = (now - hurtAt) / (feedback.shakeTime * 1000);
    const strength = feedback.shakeStrength * (1 - clamp(shake, 0, 1)) ** 2;
    const cameraEye = strength > 0 ? V.add(eye, V.scale([Math.sin(shake * 24), Math.sin(shake * 31) * 0.58, 0], strength)) : eye;
    const lines = sceneMesh(dynamic, world, first, debug && !layout.editing);
    slashMesh(slashes, world);
    impactMesh(slashes, world, cameraEye);
    dodgeDustMesh(slashes, world);
    renderer.render(cameraEye, world.player.yaw, pitch, dynamic, lines, slashes, roll);
    updateHud(now);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
