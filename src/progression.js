(() => {
  'use strict';

  const { spells } = Warloop;
  const upgrades = {
    damage: { name: '魔力', detail: '魔法のダメージ +20%', amount: .20 },
    cooldown: { name: '速詠', detail: '魔法のクールタイム −12%', amount: .12 },
    area: { name: '拡張', detail: '魔法の射程・効果範囲 +15%', amount: .15 },
    duration: { name: '持続', detail: 'アイスフィールドの効果時間 +25%', amount: .25, spell: 'ice' },
    health: { name: '活力', detail: '最大HP +20、HPも20回復', amount: 20 },
    speed: { name: '軽足', detail: '移動速度 +10%', amount: .10 },
    heal: { name: '治癒', detail: '最大HPの40%を回復', amount: .40 },
  };
  const progressionRules = { baseXp: 24, xpStep: 9, xpGrowth: .7, spellEvery: 5 };
  const slotDirections = ['up', 'right', 'down', 'left'];

  class Progression {
    constructor(random = Math.random, catalog = spells) {
      this.random = random;
      this.catalog = catalog;
      this.level = 1;
      this.xp = 0;
      this.slots = ['fire', null, null, null];
      this.learned = new Set(['fire']);
      this.bonuses = { damage: 1, cooldown: 1, area: 1, duration: 1, speed: 1 };
      this.pending = [];
      this.choice = null;
    }

    get needed() {
      const n = this.level - 1;
      return Math.round(progressionRules.baseXp + n * progressionRules.xpStep + n ** 2 * progressionRules.xpGrowth);
    }

    sample(ids) {
      const pool = ids.slice(), result = [];
      while (pool.length && result.length < 3) result.push(...pool.splice(Math.floor(this.random() * pool.length), 1));
      return result;
    }

    gain(amount) {
      this.xp += amount;
      let levels = 0;
      while (this.xp >= this.needed) {
        this.xp -= this.needed;
        this.level++;
        levels++;
        this.pending.push({ kind: 'upgrade', level: this.level });
        if ((this.level - 1) % progressionRules.spellEvery === 0) this.pending.push({ kind: 'spell', level: this.level });
      }
      this.next();
      return levels;
    }

    next() {
      if (this.choice || !this.pending.length) return;
      const entry = this.pending.shift();
      const ids = entry.kind === 'spell' ? Object.keys(this.catalog).filter(id => !this.learned.has(id))
        : Object.keys(upgrades).filter(id => !upgrades[id].spell || this.slots.includes(upgrades[id].spell));
      this.choice = { ...entry, options: this.sample(ids) };
    }

    finish() {
      this.choice = null;
      this.next();
    }

    choose(id, player) {
      const choice = this.choice;
      if (!choice || !choice.options.includes(id)) return false;
      if (choice.kind === 'spell') {
        const empty = this.slots.indexOf(null);
        if (empty < 0) this.choice = { ...choice, kind: 'replace', spell: id };
        else this.equip(empty, id);
        return true;
      }
      if (choice.kind !== 'upgrade') return false;
      const amount = upgrades[id].amount;
      if (id === 'health') {
        player.maxHp += amount;
        player.hp += amount;
      } else if (id === 'heal') player.hp = Math.min(player.maxHp, player.hp + Math.ceil(player.maxHp * amount));
      else if (id === 'cooldown') this.bonuses.cooldown *= 1 - amount;
      else this.bonuses[id] += amount;
      this.finish();
      return true;
    }

    equip(index, id) {
      this.slots[index] = id;
      this.learned.add(id);
      this.finish();
    }

    replace(index) {
      if (this.choice?.kind !== 'replace' || !Number.isInteger(index) || !this.slots[index]) return false;
      this.equip(index, this.choice.spell);
      return true;
    }

    keep() {
      if (!this.choice || this.choice.kind === 'upgrade') return false;
      this.finish();
      return true;
    }

    cooldown(id) {
      return Math.max(.12, this.catalog[id].cooldown * this.bonuses.cooldown);
    }

    spellStats(id) {
      const base = this.catalog[id], b = this.bonuses;
      return { ...base, damage: Math.round(base.damage * b.damage),
        cooldown: this.cooldown(id),
        range: base.range === undefined ? undefined : base.range * b.area,
        radius: base.radius === undefined ? undefined : base.radius * b.area,
        duration: base.duration === undefined ? undefined : base.duration * b.duration };
    }
  }

  Object.assign(Warloop, { Progression, upgrades, progressionRules, slotDirections });
})();
