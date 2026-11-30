(() => {
  'use strict';

  const { World, Renderer, Mesh, TouchControls, DesktopControls, ControlLayout, setupDisplay,
    fieldMesh, sceneMesh, magicEffects, dodgeDustMesh, firstEye, cameraFor, clamp, feedback, rules, spells,
    slotDirections, upgrades, enemyTypes, threatNames, drawEnemyEffects, V, rotate } = Warloop;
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
  const effects = [];
  const spellIcons = [...game.querySelectorAll('#attack [data-slot], #pcSpells [data-slot]')];
  const levelMenu = get('levelMenu'), levelOptions = get('levelOptions'), keepSpells = get('keepSpells');
  let shownChoice = null;
  let fieldMode = 'normal';
  const portrait = matchMedia('(orientation: portrait)');
  const coarsePointer = matchMedia('(pointer: coarse)');
  let mode = null;
  setupDisplay(() => mode ? mode === 'touch' : coarsePointer.matches);
  const states = { idle: '通常', casting: '詠唱', release: '発動', dodge: '回避', hitStagger: '被弾よろけ',
    swing: '攻撃の構え', rush: '突進', recover: '攻撃後', dead: '撃破' };
  const sounds = {
    fire: [[210, 62, .18, .15, 'triangle'], [90, 43, .20, .07, 'sawtooth']],
    thunder: [[1100, 190, .17, .13, 'sawtooth'], [580, 80, .21, .08, 'triangle']],
    ice: [[680, 510, .30, .12, 'sine'], [930, 760, .27, .07, 'triangle', .06]],
    burst: [[72, 44, .23, .18, 'triangle'], [350, 144, .20, .10, 'sine']],
    level: [[392, 587, .22, .16, 'sine'], [587, 785, .30, .12, 'triangle', .11], [785, 1046, .34, .08, 'sine', .22]],
    hit: [[135, 52, .12, .19, 'triangle']],
    heal: [[392, 523, 0.14, 0.14, 'sine'], [587, 784, 0.20, 0.14, 'sine', 0.11]],
    enemy1: [[259,91,.18,.095,'triangle']],
    enemy2: [[194,62,.23,.13,'triangle']],
    enemy3: [[143,43,.32,.15,'sawtooth'],[375,120,.21,.07,'triangle']],
    enemy4: [[100,37,.47,.18,'triangle'],[261,52,.32,.08,'sawtooth',.05]],
    enemy5: [[81,27,.59,.19,'triangle'],[154,32,.50,.12,'sawtooth',.035]],
    enemy6: [[78,24,.67,.19,'triangle'],[384,131,.66,.11,'sine',.02],[727,257,.53,.07,'triangle',.14]],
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

  let world = new World(events);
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
  const dodge = direction => world.player.dodge(direction, world.player.yaw + yawDelta);
  function spellView() {
    const { eye, yaw, pitch } = cameraFor(world, first);
    return { eye, forward: rotate([0, Math.sin(pitch), -Math.cos(pitch)], yaw),
      aspect: field.clientWidth / Math.max(1, field.clientHeight) };
  }
  function castSlot(index) {
    const id = world.progression.slots[index];
    return Boolean(id && world.magic.cast(world.player, id, spellView));
  }
  function look(dx, dy, scale) {
    yawDelta += dx * scale;
    pitchDelta -= dy * scale;
  }
  const touch = new TouchControls(game, stick, layout, {
    dodge,
    flick(direction) { return castSlot(slotDirections.indexOf(direction)); },
    look: (dx, dy) => look(dx, dy, 2.7 / Math.max(280, field.clientHeight)),
    stopMoving() { world.dashing = false; },
  });
  const desktop = new DesktopControls(field, {
    dodge,
    cast: castSlot,
    look(dx, dy) {
      look(dx, dy, 0.0028 * Number(sensitivity.value) / 100);
      const limit = 0.55 / Math.max(0.55, Math.hypot(yawDelta, pitchDelta));
      yawDelta *= limit;
      pitchDelta *= limit;
    },
    clearLook() { yawDelta = pitchDelta = 0; world.dashing = false; },
    camera: toggleCamera,
    escape() {
      if (mode !== 'pc' || !running || world.progression.choice) return false;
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
    const playable = running && !world.progression.choice && settingsMenu.hidden && !layout.editing && !document.hidden;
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

  function restart() {
    touch.reset();
    desktop.reset();
    yawDelta = pitchDelta = 0;
    if (world.mode !== fieldMode) {
      world = new World(events,undefined,fieldMode);
      renderer.setField(fieldMesh(world));
    } else world = new World(events,undefined,fieldMode);
    shownChoice = null;
    levelMenu.hidden = true;
    levelOptions.replaceChildren();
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
  }

  function start(controlMode) {
    fieldMode = document.querySelector('[name="fieldMode"]:checked').value;
    mode = controlMode;
    game.dataset.mode = mode;
    if (mode === 'touch') layout.render();
    restart();
    if (mode === 'pc') desktop.capture();
  }

  get('start').addEventListener('click', () => start('touch'));
  get('startPC').addEventListener('click', () => start('pc'));
  get('restart').addEventListener('click', () => {
    restart();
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
  const summon = get('summonMenu'), enemyType = get('enemyType');
  for (const [index, name] of threatNames.entries()) {
    const group = document.createElement('optgroup');
    group.label = '第' + (index+1) + '段階 · ' + name;
    for (const [id,info] of Object.entries(enemyTypes)) if (info.tier === index+1) {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = info.name + '  ·  第' + info.tier + '段階';
      group.append(option);
    }
    enemyType.append(group);
  }
  get('openSummon').addEventListener('click', event => {
    summon.hidden = !summon.hidden;
    event.currentTarget.setAttribute('aria-expanded', String(!summon.hidden));
  });
  get('spawnEnemy').addEventListener('click', () => {
    const enemy = world.spawnEnemy(enemyType.value);
    if (enemy) events.notice(enemy.stats.name + 'を召喚');
  });
  get('clearEnemies').addEventListener('click', () => world.clearEnemies());
  function openSettings() {
    settingsMenu.hidden = false;
    syncInput();
  }
  get('settings').addEventListener('click', openSettings);
  get('closeSettings').addEventListener('click', () => {
    settingsMenu.hidden = true;
    syncInput();
  });
  get('finishRun').addEventListener('click', () => {
    settingsMenu.hidden = true;
    running = false;
    syncInput();
    showResults();
    get('end').hidden = false;
  });
  get('returnHome').addEventListener('click', () => {
    get('end').hidden = true;
    get('entry').hidden = false;
    delete game.dataset.mode;
    mode = null;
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

  function updateChoice() {
    const run = world.progression, choice = world.player.hp ? run.choice : null;
    if (choice === shownChoice) return;
    shownChoice = choice;
    levelMenu.hidden = !choice;
    syncInput();
    if (!choice) {
      if (mode === 'pc') desktop.capture();
      return;
    }
    get('levelStep').textContent = 'LEVEL ' + choice.level;
    get('levelTitle').textContent = choice.kind === 'upgrade' ? '強化を1つ選択'
      : choice.kind === 'replace' ? spells[choice.spell].name + 'と入れ替える' : '新しい魔法を選択';
    keepSpells.hidden = choice.kind === 'upgrade';
    levelOptions.replaceChildren();
    const choices = choice.kind === 'replace' ? run.slots : choice.options;
    for (const [index, id] of choices.entries()) {
      const option = choice.kind === 'upgrade' ? upgrades[id] : spells[id];
      const button = document.createElement('button'), name = document.createElement('strong'), detail = document.createElement('span');
      button.type = 'button';
      name.textContent = (option.icon ? option.icon + '  ' : '') + option.name;
      detail.textContent = choice.kind === 'replace' ? 'スロット ' + (index + 1) : option.detail ?? option.description;
      button.append(name, detail);
      button.addEventListener('click', () => {
        if (choice !== run.choice) return;
        if (choice.kind === 'replace') run.replace(index);
        else run.choose(id, world.player);
        updateChoice();
      });
      levelOptions.append(button);
    }
    if (!choices.length) {
      const message = document.createElement('p');
      message.textContent = 'すべての魔法を獲得済みです';
      levelOptions.append(message);
    }
    (levelOptions.querySelector('button') ?? keepSpells).focus({ preventScroll: true });
  }
  keepSpells.addEventListener('click', () => {
    world.progression.keep();
    updateChoice();
  });

  function showResults() {
    const seconds = Math.floor(world.clock);
    get('resultLevel').textContent = world.progression.level;
    get('resultKills').textContent = world.kills;
    get('resultTime').textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  }

  function setMeter(name, value, max) {
    get(`${name}Bar`).style.transform = `scaleX(${value / max})`;
    get(`${name}Value`).textContent = Math.ceil(value);
  }

  function updateHud(now) {
    const player = world.player;
    const run = world.progression;
    setMeter('hp', player.hp, player.maxHp);
    setMeter('st', player.stamina, rules.maxStamina);
    get('kills').textContent = world.kills;
    get('level').textContent = run.level;
    get('xp').max = run.needed;
    get('xp').value = run.xp;
    get('xpText').textContent = run.xp + ' / ' + run.needed;
    const state = player.state;
    attack.dataset.engaged = String(!layout.editing && player.casting);
    guard.dataset.engaged = String(!layout.editing && player.dodging);
    for (const icon of spellIcons) {
      const id = run.slots[Number(icon.dataset.slot)], remaining = id && !layout.editing ? player.cooldowns[id] : 0;
      const lastId = icon.dataset.spell;
      if (lastId !== (id ?? '')) {
        icon.dataset.spell = id ?? '';
        icon.querySelector('b').textContent = id ? spells[id].icon : '';
        icon.title = id ? spells[id].name : '空きスロット';
      }
      const cooldown = id ? run.cooldown(id) : 1;
      icon.style.setProperty('--remaining', (clamp(remaining / cooldown, 0, 1) * 360) + 'deg');
      icon.dataset.ready = String(Boolean(id) && remaining <= 0);
      icon.querySelector('small').textContent = remaining > 0 ? Math.ceil(remaining) : '';
    }
    const red = 1 - clamp((now - hurtAt) / (feedback.hurtFade * 1000), 0, 1);
    game.style.setProperty('--hurt', String(red ** 1.5));
    game.style.setProperty('--level-glow', String(run.choice && player.hp ? .64 :
      clamp(1 - (world.clock - world.levelFlash) / .85, 0, 1)));
    stick.classList.toggle('dashing', world.dashing);
    get('crosshair').hidden = state === 'dead';
    if (now >= noticeUntil) notice.textContent = '';
    if (debug) {
      const lastImpact = world.magic.lastImpact;
      const coords = values => values.map(value => value.toFixed(2)).join(', ');
      const contact = lastImpact && world.clock - lastImpact.time <= .8
        ? spells[lastImpact.id].name + ' (' + coords(lastImpact.position) + ')' : '—';
      stats.textContent = [
        states[state] + '  |  ' + (player.spell ? spells[player.spell].name : '魔法使い'),
        run.slots.filter(Boolean).map(id => spells[id].name + ' ' + player.cooldowns[id].toFixed(1) + 's').join('  '),
        '火球 ' + world.magic.projectiles.length + '  |  氷域 ' + world.magic.fields.length + '  |  接触 ' + contact,
        '視点位置 (' + coords(firstEye(world)) + ')',
        world.speed.toFixed(2) + ' m/s  |  ' + (world.grounded ? '接地' : '空中') + (world.dashing ? '・ダッシュ' : ''),
        '自動ジャンプ ' + (world.jumpPath ? '軌道あり' : world.jumpProbe?.hit ? '障害物を検出' : '—'),
      ].join('\n');
      get('enemyStats').textContent = world.enemies.map(enemy =>
        enemy.stats.name + '　' + states[enemy.state] + '　HP ' + Math.ceil(enemy.hp) + '/' + enemy.maxHp).join('\n');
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
        accumulator -= step;
        if (world.progression.choice) {
          accumulator = 0;
          break;
        }
      }
      updateChoice();
    } else {
      accumulator = 0;
      yawDelta = pitchDelta = 0;
    }
    previous = now;
    const shake = clamp((now - hurtAt) / (feedback.shakeTime * 1000),0,1);
    const strength = feedback.shakeStrength * (1 - shake) ** 2;
    const rumble = world.enemyCombat.shake, time = world.clock;
    const shakeOffset = [Math.sin(shake*24)*strength+Math.sin(time*38)*rumble*.55,
      Math.sin(shake*31)*strength*.58+Math.sin(time*49)*rumble*.40,0];
    const { eye, yaw, pitch, roll } = cameraFor(world, first, shakeOffset);
    const lines = sceneMesh(dynamic, world, first, debug && !layout.editing);
    magicEffects(effects, world);
    drawEnemyEffects(effects,world,eye);
    dodgeDustMesh(effects, world);
    renderer.render(eye, yaw, pitch, dynamic, lines, effects, roll);
    updateHud(now);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
