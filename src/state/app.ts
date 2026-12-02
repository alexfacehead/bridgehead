import { VIRTUAL } from '../game/config';
import { World } from '../game/world';
import { Renderer } from '../render/renderer';
import { Input } from '../engine/input';
import { AudioEngine } from '../engine/audio';
import { Assets } from '../engine/assets';
import { LEVELS } from '../levels';
import { generateLevel } from '../levels/generate';
import { WEAPONS, weaponStats } from '../game/weapons';
import type { Level } from '../levels/types';
import type { Screen, MenuButton } from '../ui/screen';
import { type RunReward } from '../meta/rewards';
import { councilSiegeLevel } from '../levels/council';
import { DOCTRINES } from '../game/upgrades';
import { CONTRACTS, CREW, ASPECTS, ROUTES, contractProgress, selectContract, selectDoctrine, selectAspect, selectThreat,
  startExpedition, chooseExpeditionRoute, settleOperations, bankExpedition, canReforge, reforge, nextGoal, selectLegacy, LEGACIES, operationMods, missionSeed, operationReward } from '../meta/operations';
import { Activity, campaignWithDiscoveries, discoveryJournal, recordDiscovery, recordActivityResult, ACTIVITIES, type ActivityKind } from '../game/discovery';
import { OPERATIONS, operationLevel, echoBossLevel, expeditionLevel, firingRangeLevel, encodeMissionCode, levelFromMissionCode } from '../levels/operations';
import { desiredLane, wantsOverdrive } from '../game/autopilot';

import {
  loadProfile,
  saveProfile,
  profileToMods,
  upgradeCost,
  UPGRADES,
  ARMORY_TIERS,
  tierCap,
  WEAPON_SHOP,
  COSMETICS,
  CONSUMABLES,
  type Profile, serializeProfile, importProfile,
} from '../meta/profile';

type Scene = 'title' | 'levelSelect' | 'shop' | 'game' | 'results' | 'base' | 'barracks' | 'contracts' | 'warTable' | 'journal' | 'legacy' | 'settings' | 'activity';

const W = VIRTUAL.width;
const BIOME_ACCENT: Record<string, string> = { ocean: '#7ff4ea', canyon: '#ffb072', void: '#c1a8ff', storm: '#9be8ff', rift: '#ff9ae6' };
const SHOP_TABS = ['Upgrades', 'Weapons', 'Items', 'Skins'];

// Top-level controller: owns the profile + World and routes between menu
// scenes and the in-level game.
export class App {
  private profile: Profile = loadProfile();
  private world = new World(LEVELS[0]);
  private renderer: Renderer;

  private audio = new AudioEngine();
  private scene: Scene = 'title';
  private selectedLevel = 0;
  private focus = 2;
  private notice = '';
  private noticeTimer = 0;
  private shopTab = 0;

  private screen: Screen = { title: '', buttons: [] };
  private lastResult: 'won' | 'lost' = 'won';
  private coinsAwarded = 0;
  private runCoinMult = 1;
  private reward: RunReward | null = null;
  private page = 0;
  private runKind: 'campaign' | 'frontier' | 'trial' | 'expedition' = 'campaign';
  private activeOperation: string | null = null;
  private customLevel: Level | null = null;
  private runId = '';
  private resultNotices: string[] = [];
  private activity: Activity | null = null;
  private activityPractice = true;
  private activitySettled = false;
  private activityPaused = false;
  private reforgeReview = false;
  private journalOffset = 0;
  private archiveOffset = 0;
  private exportNotice = '';
  /** Frame timings from the loop (shown with the F key). */
  perf = { workMs: 0, frameMs: 16.7, stepHz: 60, quality: 1 };
  private showPerf = false;
  /** Hidden demo mode (?demo=1): the autopilot plays so a build can be watched. */
  demo = false;
  private demoPause = 0;
  private resultsAge = 0;
  private fade = 0; // 1 -> 0 after every scene change
  private fadedScene: Scene = 'title';

  constructor(assets: Assets) {
    this.renderer = new Renderer(assets);
    try { this.renderer.reducedEffects = localStorage.getItem('tb.effects') === 'reduced'; } catch { /* defaults */ }
  }

  /** The display tells the renderer how many real pixels a virtual unit covers. */
  setPixelScale(pixelScale: number): void { this.renderer.setPixelScale(pixelScale); }

  update(dt: number, input: Input): void {
    this.renderer.clock += dt;
    if (this.fadedScene !== this.scene) { this.fadedScene = this.scene; this.fade = this.scene === 'results' ? 0 : 1; }
    this.fade = Math.max(0, this.fade - dt * 4.5);
    if (input.consume('perf')) this.showPerf = !this.showPerf;
    this.renderer.perfText = this.showPerf ? `${Math.round(1000 / Math.max(1, this.perf.frameMs))} FPS · ${this.perf.workMs.toFixed(1)} ms work · ${this.perf.stepHz} Hz · res ${Math.round(this.perf.quality * 100)}%` : '';
    if (input.consume('sound')) this.audio.toggle();
    if (input.consume('music')) this.audio.toggleMusic();
    this.noticeTimer = Math.max(0, this.noticeTimer - dt);
    if (this.noticeTimer === 0) this.notice = '';
    if (this.scene === 'activity') { this.updateActivity(dt, input); return; }
    if (this.scene === 'game') {
      this.updateGame(dt, input);
      input.setCursor?.(this.world.status === 'playing' ? 'crosshair' : 'pointer');
      this.audio.chain = this.world.combo;
      for (const event of new Set(this.world.audioEvents)) this.audio.play(event === 'ability' && this.world.doctrine !== 'balanced' ? `ability:${this.world.doctrine}` : event);
      this.world.audioEvents.length = 0;
      this.audio.update(this.world.status === 'playing', this.world.level.biome, this.world.bossActive, this.world.combo, this.world.overdriveTimer > 0);
      return;
    }
    this.audio.update(false);
    if (this.scene === 'results') this.resultsAge += dt;
    this.screen = this.buildScreen();
    this.handleMenuInput(input);
    this.screen = this.buildScreen();
    const hovered = this.screen.buttons.find(b => this.hit(b, input.pointerX ?? -1, input.pointerY ?? -1));
    input.setCursor?.(hovered?.action ? 'pointer' : 'default');
  }

  render(ctx: CanvasRenderingContext2D): void {
    switch (this.scene) {
      case 'activity':
        if (this.activity) this.renderer.drawActivity(ctx, this.activity, this.activityPaused, this.activityPractice, this.focus);
        break;
      case 'game':
        this.renderer.draw(ctx, this.world);
        break;
      case 'results':
        this.renderer.draw(ctx, this.world);
        ctx.fillStyle = 'rgba(4,6,12,0.74)';
        ctx.fillRect(0, 0, VIRTUAL.width, VIRTUAL.height);
        this.renderer.drawScreen(ctx, this.screen);
        break;
      default:
        this.renderer.menuBg(ctx);
        this.renderer.drawScreen(ctx, this.screen);
    }
    if (this.fade > 0 && !this.renderer.reducedEffects) {
      ctx.fillStyle = `rgba(4,12,22,${(this.fade * this.fade).toFixed(3)})`;
      ctx.fillRect(0, 0, VIRTUAL.width, VIRTUAL.height);
    }
  }

  // ---- game scene --------------------------------------------------------

  /** Demo mode: steer with the autopilot and resolve choice dialogs after a beat. */
  private demoInput(dt: number, input: Input): Input {
    const w = this.world;
    if (w.status === 'weaponChoice' || w.status === 'fieldChoice') {
      this.demoPause += dt;
      if (this.demoPause > 1.2) { this.demoPause = 0; if (w.status === 'weaponChoice') w.applyWeaponChoice(true); else w.applyFieldChoice(0); }
    } else this.demoPause = 0;
    if (w.status === 'playing' && wantsOverdrive(w)) w.activateOverdrive();
    const pilot = Object.create(input) as Input;
    pilot.pointerActive = true; pilot.pointerType = 'mouse'; pilot.pointerX = desiredLane(w); pilot.pointerY = 500;
    pilot.left = pilot.right = false;
    return pilot;
  }

  /** Jump straight into a campaign chapter (used by demo links). */
  startChapter(index: number): void { this.startRun(Math.max(0, Math.min(LEVELS.length - 1, index))); }

  private updateGame(dt: number, input: Input): void {
    const w = this.world;
    if (this.demo) input = this.demoInput(dt, input);
    const click = input.consumeClick();
    const px = click?.x ?? input.pointerX ?? -1, py = click?.y ?? input.pointerY ?? -1;
    const hover = input.pointerActive;
    // An unattended demo keeps running when the window loses focus.
    if (input.consume('autoPause') && w.status === 'playing' && !this.demo) { w.status = 'paused'; input.clearEdges(); }
    switch (w.status) {
      case 'playing':
        if (input.consume('pause') || input.consume('back') || (click && px >= W - 74 && px <= W && py >= 12 && py <= 76)) {
          input.clearEdges(); w.pauseSelection = 0; w.status = 'paused'; break;
        }
        if (input.consume('ability') || (click && px >= 278 && px <= W - 20 && py >= 883 && py <= 943)) w.activateOverdrive();
        input.consume('confirm');
        // Impact freeze and boss-kill slow motion are presentation only: the
        // simulation itself always advances in ordinary fixed steps.
        if (w.hitStop > 0) w.hitStop = Math.max(0, w.hitStop - dt);
        else if (w.slowMo > 0) { w.slowMo = Math.max(0, w.slowMo - dt); w.update(dt * 0.35, input); }
        else w.update(dt, input);
        if (w.discoveryEvents.length && this.activeOperation !== 'shared' && this.activeOperation !== 'range') {
          for (const id of w.discoveryEvents) if(recordDiscovery(this.profile.discovery, id))this.audio.play('signal');
          w.discoveryEvents.length = 0; saveProfile(this.profile);
        }
        if (w.status as string === 'won' || w.status as string === 'lost') this.endRun(w.status as 'won' | 'lost');
        break;
      case 'paused': {
        const selected = px >= 100 && px <= W - 100 ? py >= 485 && py <= 555 ? 0 : py >= 585 && py <= 651 ? 1 : -1 : -1;
        if (hover && selected >= 0) w.pauseSelection = selected;
        if (input.consume('navDown') || input.consume('navUp')) w.pauseSelection = 1 - w.pauseSelection;
        const resume = input.consume('pause') || input.consume('back');
        if (resume || (click && selected >= 0) || (!click && input.consume('confirm'))) {
          if (resume || (click ? selected : w.pauseSelection) === 0) w.status = 'playing';
          else { this.go('base'); }
          input.clearEdges();
        }
        break;
      }
      case 'fieldChoice': {
        const selected = px >= 32 && px <= W - 32 && py >= 303 && py <= 743 && (py - 303) % 154 <= 132 ? Math.floor((py - 303) / 154) : -1;
        if (hover && selected >= 0 && selected < w.fieldChoices.length) w.fieldSelection = selected;
        if (input.consume('navDown') || input.consume('navRight')) w.fieldSelection = (w.fieldSelection + 1) % w.fieldChoices.length;
        if (input.consume('navUp') || input.consume('navLeft')) w.fieldSelection = (w.fieldSelection + w.fieldChoices.length - 1) % w.fieldChoices.length;
        if (click && selected >= 0 && selected < w.fieldChoices.length) { w.applyFieldChoice(selected); input.clearEdges(); }
        else if (!click && input.consume('confirm')) { w.applyFieldChoice(w.fieldSelection); input.clearEdges(); }
        break;
      }
      case 'weaponChoice': {
        const selected = py >= 340 && py <= 690 ? px >= 30 && px <= 260 ? 0 : px >= 280 && px <= 510 ? 1 : -1 : -1;
        if (hover && selected >= 0) w.choiceSelection = selected;
        if (input.consume('navLeft')) w.choiceSelection = 0;
        if (input.consume('navRight')) w.choiceSelection = 1;
        if (click && selected >= 0) { w.applyWeaponChoice(selected === 1); input.clearEdges(); }
        else if (!click && input.consume('confirm')) { w.applyWeaponChoice(w.choiceSelection === 1); input.clearEdges(); }
        break;
      }
    }
    // Menu navigation must never leak into a later choice dialog.
    for (const action of ['navLeft', 'navRight', 'navUp', 'navDown', 'ability', 'confirm', 'back', 'pause']) input.consume(action);
  }

  private startRun(index: number, custom: Level | null = null, kind: 'campaign' | 'frontier' | 'trial' | 'expedition' = index < LEVELS.length ? 'campaign' : 'frontier', operationId: string | null = null): void {
    this.selectedLevel = index;
    this.runKind = kind; this.customLevel = custom; this.activeOperation = operationId;
    this.runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2,9)}`;
    this.resultNotices = [];
    const mods = operationMods(this.profile, profileToMods(this.profile), kind);
    const c = this.profile.consumables;
    const practice = operationId === 'range' || operationId === 'shared';
    if (!practice && c.shield > 0 && !mods.openingShield) {
      mods.shield = true;
      c.shield--;
    }
    if (!practice && c.reinforce > 0) {
      mods.bonusStartTroops += 5;
      c.reinforce--;
    }
    if (!practice && c.coin2x > 0) {
      mods.coinMult = 2;
      c.coin2x--;
    }
    this.runCoinMult = mods.coinMult;
    saveProfile(this.profile);

    this.world.difficulty = this.profile.difficulty;
    this.world.runMods = mods;
    this.world.mobSpeedScale = 1; // Chapter data and named difficulty define the full speed curve.
    const level = custom ?? campaignWithDiscoveries(this.levelFor(index), this.profile.discovery, this.profile.wins > 0);
    this.world.setLevel(level);
    this.world.start();
    this.scene = 'game';
  }

  private levelFor(index: number): Level {
    return index < LEVELS.length ? LEVELS[index] : generateLevel(index);
  }

  private endRun(result: 'won' | 'lost'): void {
    if (this.runId && this.profile.operations.settledRuns.includes(this.runId)) return;
    if (result === 'won' && this.world.objectiveProgress.complete) {
      if (this.activeOperation === 'survey') recordDiscovery(this.profile.discovery, 'recon-scan');
      if (this.activeOperation === 'echo') recordDiscovery(this.profile.discovery, 'echo-defeated');
    }
    this.reward = operationReward(this.profile, { won: result === 'won', levelId: this.world.level.id, index: this.selectedLevel,
      difficulty: this.world.difficulty, stars: this.world.stars, salvage: this.world.coinsEarned, coinMult: this.runCoinMult, kind: this.runKind, operationId: this.activeOperation ?? undefined, id: this.runId });
    if (this.activeOperation === 'range' || this.activeOperation === 'shared') {
      this.reward = { salvage: 0, clear: 0, mastery: 0, veteran: 0, coins: 0, diamonds: 0, reasons: [], claims: [] };
    }
    this.profile.coins += this.reward.coins;
    this.profile.diamonds += this.reward.diamonds;
    this.profile.rewardClaims.push(...this.reward.claims);
    if (result === 'won' && this.runKind !== 'trial') this.profile.wins++;
    if (result === 'won' && !this.customLevel) {
      const key = this.world.level.id + ':' + this.world.difficulty;
      const previous = this.profile.records[key];
      this.profile.records[key] = { stars: Math.max(previous?.stars ?? 0, this.world.stars), time: Math.min(previous?.time ?? Infinity, this.world.time), score: Math.max(previous?.score ?? 0, this.world.score) };
      // unlock the next level (endless: no cap once past the handcrafted set)
      this.profile.bestLevel = Math.max(this.profile.bestLevel, this.selectedLevel + 1);
    }
    let extraCoins = 0;
    if (this.activeOperation !== 'range' && this.activeOperation !== 'shared') {
      const settlement = settleOperations(this.profile, { id: this.runId, kind: this.runKind,
        won: result === 'won', levelId: this.world.level.id, index: this.selectedLevel, stars: this.world.stars,
        time: this.world.time, score: this.world.score, ...this.world.stats,
        weapon: this.world.cluster.weaponId, startWeapon: this.profile.loadout, doctrine: this.profile.operations.doctrine,
        upgrades: this.world.takenUpgrades, synergies: this.world.activeSynergies, discoveries: this.profile.discovery.found, objectiveComplete: this.world.objectiveProgress?.complete, operationId: this.activeOperation ?? undefined });
      this.profile = settlement.profile; this.resultNotices = settlement.notices; extraCoins = settlement.coins;
    }
    saveProfile(this.profile);
    this.coinsAwarded = this.reward.coins + extraCoins;
    this.lastResult = result;
    this.scene = 'results';
    this.resultsAge = 0;
    this.focus = 0;
  }

  // ---- menu input --------------------------------------------------------

  private handleMenuInput(input: Input): void {
    const btns = this.screen.buttons;
    if (btns.length === 0) return;

    if (input.pointerActive && input.pointerX !== null && input.pointerY !== null) {
      const px = input.pointerX;
      const py = input.pointerY;
      for (let i = 0; i < btns.length; i++) {
        if (this.hit(btns[i], px, py)) {
          this.focus = i;
          break;
        }
      }
    }

    if (this.scene === 'shop') {
      if (input.consume('navLeft')) {
        this.shopTab = (this.shopTab + SHOP_TABS.length - 1) % SHOP_TABS.length;
        this.focus = this.shopTab;
        return;
      }
      if (input.consume('navRight')) {
        this.shopTab = (this.shopTab + 1) % SHOP_TABS.length;
        this.focus = this.shopTab;
        return;
      }
    }
    const stepFocus = (direction: number): void => {
      for (let n = 0; n < btns.length; n++) { this.focus = (this.focus + direction + btns.length) % btns.length; if (btns[this.focus].action) break; }
    };
    if (input.consume('navDown')) stepFocus(1);
    if (input.consume('navUp')) stepFocus(-1);
    if (this.scene !== 'shop') { if (input.consume('navLeft')) stepFocus(-1); if (input.consume('navRight')) stepFocus(1); }
    this.focus = Math.max(0, Math.min(this.focus, btns.length - 1));

    let activate = false;
    const click = input.consumeClick();
    if (click) {
      const px = click.x;
      const py = click.y;
      const i = btns.findIndex((b) => this.hit(b, px, py));
      if (i >= 0) {
        this.focus = i;
        activate = true;
      }
    } else if (input.consume('confirm')) {
      activate = true;
    }

    if (activate) {
      const b = btns[this.focus];
      if (b && b.action) { this.audio.play('ui'); b.action(); input.clearEdges(); }
      return;
    }
    if (input.consume('back')) {
      if (this.scene !== 'title') {
        this.go(['base', 'levelSelect', 'shop'].includes(this.scene) ? 'title' : 'base');
      }
    }
  }

  private hit(b: MenuButton, px: number, py: number): boolean {
    return px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h;
  }

  // ---- screen builders ---------------------------------------------------

  private buildScreen(): Screen {
    switch (this.scene) {
      case 'title':
        return this.titleScreen();
      case 'levelSelect':
        return this.levelSelectScreen();
      case 'shop':
        return this.shopScreen();
      case 'results': return this.resultsScreen();
      case 'base': return this.baseScreen();
      case 'barracks': return this.barracksScreen();
      case 'contracts': return this.contractsScreen();
      case 'warTable': return this.warTableScreen();
      case 'journal': return this.journalScreen();
      case 'legacy': return this.legacyScreen();
      case 'settings': return this.settingsScreen();
      default:
        return { title: '', buttons: [] };
    }
  }

  private focusFlags(buttons: MenuButton[]): void {
    buttons.forEach((b, i) => (b.focused = i === this.focus));
  }

  private titleScreen(): Screen {
    const difficulty = this.profile.difficulty;
    const mode = (d: 'standard' | 'veteran'): void => { this.profile.difficulty = d; saveProfile(this.profile); };
    const buttons: MenuButton[] = [
      { x: 34, y: 464, w: 226, h: 44, label: 'STANDARD', centered: true, state: difficulty === 'standard' ? 'selected' : 'normal', action: () => mode('standard') },
      { x: 280, y: 464, w: 226, h: 44, label: 'VETERAN / +35% COINS', centered: true, state: difficulty === 'veteran' ? 'selected' : 'normal', action: () => mode('veteran') },
      { x: 34, y: 532, w: 472, h: 76, label: 'DEPLOY SQUAD', sub: 'Continue your expedition', focused: true, accent: '#a5edce', action: () => this.startRun(this.profile.bestLevel) },
      { x: 34, y: 625, w: 472, h: 62, label: 'CAMPAIGN', sub: 'Five chapters. Five rules. Five bosses.', action: () => this.go('levelSelect'), accent: '#92d8ea' },
      { x: 34, y: 704, w: 472, h: 62, label: 'ARMORY', sub: 'Research tiers, train your squad & choose a loadout', action: () => this.go('shop'), accent: '#ffc886' },
      { x: 205, y: 786, w: 150, h: 34, label: this.audio.musicMuted ? 'MUSIC OFF / N' : 'MUSIC ON / N', centered: true, action: () => this.audio.toggleMusic() },
      { x: 365, y: 786, w: 141, h: 34, label: this.audio.muted ? 'SOUND OFF / M' : 'SOUND ON / M', centered: true, action: () => this.audio.toggle() },
      { x: 34, y: 391, w: 472, h: 56, label: 'FIELD BASE', sub: nextGoal(this.profile), accent: '#c9baff', action: () => this.go('base') },
    ];
    this.focusFlags(buttons);
    return { title: 'BRIDGEHEAD', variant: 'title', coins: this.profile.coins, diamonds: this.profile.diamonds,
      info: ['Mouse to steer / touch to drag / A D or ← →.', 'Enter / click: select. Space / E: Overdrive. P / Esc: pause.'], buttons,
      footer: 'AN ORIGINAL ARCADE EXPEDITION' };
  }

  private levelSelectScreen(): Screen {
    const bw = 440;
    const x = (W - bw) / 2;
    const buttons: MenuButton[] = [];
    let y = 155;
    LEVELS.forEach((lvl, i) => {
      const unlocked = i <= this.profile.bestLevel;
      buttons.push({
        x,
        y,
        w: bw,
        h: 70,
        label: `${i + 1}.  ${lvl.name}`,
        sub: unlocked ? lvl.rule ?? lvl.subtitle : 'Clear the previous chapter to unlock',
        tag: unlocked ? (() => { const record = this.profile.records[lvl.id + ':' + this.profile.difficulty]; return record ? `${'★'.repeat(record.stars)}${'☆'.repeat(3 - record.stars)}  ${record.time.toFixed(0)}s` : '+1 ◆'; })() : undefined,
        state: unlocked ? 'normal' : 'locked',
        accent: BIOME_ACCENT[lvl.biome ?? 'ocean'] ?? '#4cc9f0',
        action: unlocked ? () => this.startRun(i) : undefined,
      });
      y += 86;
    });
    // Endless mode (procedurally generated, unlocked after clearing the campaign)
    const endlessUnlocked = this.profile.bestLevel >= LEVELS.length;
    const startIdx = Math.max(LEVELS.length, this.profile.bestLevel);
    buttons.push({
      x,
      y,
      w: bw,
      h: 70,
      label: '∞  Endless',
      sub: endlessUnlocked ? `Depth ${startIdx + 1} — procedural, scaling` : 'Clear all five chapters to unlock',
      state: endlessUnlocked ? 'normal' : 'locked',
      accent: '#f72585',
      action: endlessUnlocked ? () => this.startRun(startIdx) : undefined,
    });
    y += 86;
    buttons.push({ x, y: y + 14, w: bw, h: 56, label: '←  Back', accent: '#8c96a3', action: () => this.go('title') });
    this.focusFlags(buttons);
    return { title: 'CAMPAIGN', coins: this.profile.coins, diamonds: this.profile.diamonds, buttons, footer: 'MOUSE / TOUCH SELECT  •  ↑ ↓ + ENTER  •  ESC BACK' };
  }

  private shopScreen(): Screen {
    const buttons: MenuButton[] = [];
    // tabs
    const tabW = 108;
    const totalW = tabW * SHOP_TABS.length + 6 * (SHOP_TABS.length - 1);
    let tx = (W - totalW) / 2;
    SHOP_TABS.forEach((name, i) => {
      buttons.push({
        x: tx,
        y: 144,
        w: tabW,
        h: 42,
        label: name,
        centered: true,
        state: i === this.shopTab ? 'selected' : 'normal',
        accent: '#4cc9f0',
        action: () => {
          this.shopTab = i;
          this.focus = i;
        },
      });
      tx += tabW + 6;
    });

    const bw = 400;
    const x = (W - bw) / 2;
    let y = 195;
    const push = (b: Omit<MenuButton, 'x' | 'y' | 'w' | 'h'>) => {
      buttons.push({ x, y, w: bw, h: 48, ...b });
      y += 52;
    };

    if (this.shopTab === 0) {
      const tier = this.profile.armoryTier, next = ARMORY_TIERS[tier + 1];
      buttons.push({ x, y: 288, w: bw, h: 66, label: next ? `RESEARCH ${next.name}` : 'APEX RESEARCH COMPLETE',
        sub: next ? next.perk : 'Opening shield + longer Overdrive on every run', price: next?.cost, currency: 'diamonds',
        accent: '#bcb0ff', state: next ? 'normal' : 'owned', action: next ? () => this.unlockTier() : undefined });
      y = 374;
      for (const def of UPGRADES) {
        const lvl = this.profile.upgrades[def.id], cap = tierCap(def, tier), maxed = lvl >= def.max, tierLocked = lvl >= cap && !maxed;
        const current = def.unit === 'pct' ? `+${Math.round(def.per * lvl * 100)}%` : `+${lvl}`;
        const nextGain = def.unit === 'pct' ? `+${Math.round(def.per * 100)}%` : '+1 troop';
        buttons.push({ x, y, w: bw, h: 76, label: `${def.name}  /  ${lvl}`,
          sub: `${def.desc}: ${current}  •  ${maxed ? 'Mastered' : tierLocked ? 'Research next tier' : `next ${nextGain}`}`,
          ranks: { level: lvl, cap, max: def.max }, price: maxed || tierLocked ? undefined : upgradeCost(def, lvl),
          state: maxed ? 'owned' : tierLocked ? 'locked' : 'normal', accent: '#9be5d4',
          action: maxed || tierLocked ? undefined : () => this.buyUpgrade(def.id) });
        y += 83;
      }
    } else if (this.shopTab === 1) {
      const entries = [{ id: 'pistol', price: 0, tier: 0 }, ...WEAPON_SHOP];
      for (const e of entries) {
        const w = WEAPONS[e.id];
        const unlocked = this.profile.unlockedWeapons.includes(e.id);
        const equipped = this.profile.loadout === e.id;
        const tierLocked = !unlocked && (e.tier ?? 0) > this.profile.armoryTier;
        const stats = weaponStats(w, LEVELS[0].baseline);
        const statLine = `${stats.dps.toFixed(1)} DPS/troop • ${stats.specials[0] ?? 'Focused fire'}`;
        push({
          label: w.name,
          sub: tierLocked ? `${ARMORY_TIERS[e.tier!].name} research required` : `${equipped ? 'Equipped • ' : ''}${statLine}`,
          price: unlocked ? undefined : e.price,
          state: equipped ? 'selected' : unlocked ? 'owned' : 'locked',
          accent: w.color,
          action: tierLocked ? undefined : () => this.buyOrEquipWeapon(e.id, e.price),
        });
      }
    } else if (this.shopTab === 2) {
      for (const def of CONSUMABLES) {
        const owned = this.profile.consumables[def.id];
        const included = def.id === 'shield' && this.profile.armoryTier >= 2;
        push({
          label: `${def.name}  (x${owned})`,
          sub: included ? 'Included in every expedition with Apex research' : def.desc,
          price: included ? undefined : def.price,
          state: included ? 'owned' : 'normal',
          accent: '#06d6a0',
          action: included ? undefined : () => this.buyConsumable(def.id, def.price),
        });
      }
    } else {
      for (const c of COSMETICS) {
        const owned = this.profile.ownedCosmetics.includes(c.id);
        const equipped = this.profile.cosmetic === c.id;
        push({
          label: c.name,
          sub: equipped ? 'Equipped' : owned ? 'Tap to equip' : c.id === 'aurora' ? 'Follow the signals and defeat Echo Sentinel' : 'Unlock skin',
          price: owned ? undefined : c.price,
          state: equipped ? 'selected' : owned ? 'owned' : 'locked',
          accent: c.body,
          action: c.id === 'aurora' && !owned ? undefined : () => this.buyOrEquipCosmetic(c.id, c.price),
        });
      }
    }

    buttons.push({ x, y: y + 8, w: bw, h: 50, label: '←  Back', accent: '#8c96a3', action: () => this.go('title') });
    this.focusFlags(buttons);
    return {
      title: 'ARMORY',
      coins: this.profile.coins, diamonds: this.profile.diamonds,
      armory: this.shopTab === 0 ? { tier: this.profile.armoryTier, wins: this.profile.wins } : undefined,
      buttons,
      notice: this.notice || undefined,
      footer: '← → TABS  •  ↑ ↓ + ENTER  •  CLICK TO BUY  •  ESC BACK',
    };
  }

  private resultsScreen(): Screen {
    const won = this.lastResult === 'won';
    const bw = 300;
    const x = (W - bw) / 2;
    const buttons: MenuButton[] = [];
    let y = 480;
    if(this.runKind === 'expedition'){buttons.push({x,y,w:bw,h:64,label:'WAR TABLE / BANK OR PUSH',accent:'#a4dfcc',action:()=>this.go('warTable')});y+=78;}
    const hasNext = won && !this.customLevel; // endless: there is always a next level
    if (hasNext) {
      buttons.push({ x, y, w: bw, h: 64, label: '▶  Next Level', accent: '#7CFC00', action: () => this.startRun(this.selectedLevel + 1) });
      y += 78;
    }
    if (this.runKind !== 'expedition') buttons.push({ x, y, w: bw, h: 64, label: '↻  Retry', accent: '#4cc9f0', action: () => this.startRun(this.selectedLevel, this.customLevel, this.runKind, this.activeOperation) });
    y += 78;
    buttons.push({ x, y, w: bw, h: 64, label: 'TRAIN & RESEARCH', accent: '#c3b6ff', action: () => this.go('shop') });
    y += 78;
    // Both ways out sit side by side: the base, or straight back to the main menu.
    buttons.push({ x, y, w: bw / 2 - 5, h: 64, label: '⌂  FIELD BASE', centered: true, action: () => this.go('base') });
    buttons.push({ x: x + bw / 2 + 5, y, w: bw / 2 - 5, h: 64, label: '←  MAIN MENU', centered: true, action: () => this.go('title') });
    this.focusFlags(buttons);
    const w = this.world, objectiveMissed = !!w.level.objective && !w.objectiveProgress.complete;
    const notes = [
      ...(!won ? [objectiveMissed ? `Objective: ${w.objectiveProgress.label} ${w.objectiveProgress.current}/${w.objectiveProgress.target}` : `Last hit: ${w.lastDamageCause || 'enemy contact'}`] : []),
      ...(this.reward?.reasons.slice(0, 2).map(reason => '◆ ' + reason) ?? []),
      ...this.resultNotices.slice(0, 2).map(note => note.length > 70 ? note.slice(0, 67) + '…' : note),
    ].slice(0, 3);
    return {
      title: won ? 'MISSION COMPLETE' : 'SQUAD LOST', variant: 'results',
      coins: this.profile.coins, diamonds: this.profile.diamonds,
      results: {
        won, stars: w.stars, time: w.time, kills: w.kills, chain: w.bestCombo, casualties: w.damageTaken,
        coins: this.coinsAwarded, diamonds: this.reward?.diamonds ?? 0,
        breakdown: `Salvage ${this.reward?.salvage ?? 0}  ·  clear ${this.reward?.clear ?? 0}  ·  mastery ${this.reward?.mastery ?? 0}${this.reward?.veteran ? '  ·  veteran ' + this.reward.veteran : ''}  ·  next ◆ in ${3 - this.profile.wins % 3} win${3 - this.profile.wins % 3 === 1 ? '' : 's'}`,
        notes,
        hint: won ? '3★: finish under 95 seconds and lose no more than 12 troops.' : objectiveMissed ? 'Focus the marked objective before reaching extraction.' : 'Watch the marked lanes. Overdrive absorbs a hit.',
        age: this.resultsAge,
      },
      buttons,
      footer: 'CLICK / TOUCH SELECT  •  ↑ ↓ + ENTER',
    };
  }

  private menu(title: string, buttons: MenuButton[], extra: Partial<Screen> = {}): Screen {
    this.focusFlags(buttons);
    return { title, coins: this.profile.coins, diamonds: this.profile.diamonds, buttons,
      notice: this.notice || undefined, footer: 'MOUSE / TOUCH  •  ARROWS + ENTER  •  ESC BACK', ...extra };
  }
  private row(y: number, label: string, sub: string, action?: () => void, accent = '#a6e5d4', state: MenuButton['state'] = 'normal', h = 62): MenuButton {
    return { x: 34, y, w: W - 68, h, label, sub: sub || undefined, action, accent, state };
  }
  private commit(profile: Profile, notice?: string): void {
    this.profile = profile; saveProfile(profile);
    if (notice) this.purchaseNotice(notice);
  }
  private baseScreen(): Screen {
    const op = this.profile.operations;
    const facilities = ['barracks', ...(op.rescuedCrew.includes('mara') ? ['war-table'] : []), ...(op.rescuedCrew.includes('ivo') ? ['observatory'] : []), ...(op.rescuedCrew.includes('sable') ? ['workshop'] : [])];
    return this.menu('FIELD BASE', [
      this.row(440, 'WAR TABLE', op.expedition.active ? `Expedition ${op.expedition.step + 1}/3 • choose a route or bank` : 'Operations, expeditions & optional threats', () => this.go('warTable'), '#91dce6'),
      this.row(510, 'BARRACKS', `${DOCTRINES.find(d => d.id === op.doctrine)?.name} doctrine • weapon aspects`, () => this.go('barracks'), '#e5b3ef'),
      this.row(580, 'CONTRACT BOARD', 'Choose a persistent objective. Earn useful rewards.', () => this.go('contracts'), '#ffd19b'),
      this.row(650, 'OBSERVATORY', 'Signals, field notes, builds & short activities', () => this.go('journal'), '#b9b2f1'),
      this.row(720, 'ARMORY / RESEARCH', 'Permanent training, loadout & diamond tiers', () => this.go('shop'), '#a6dfb4'),
      { x: 34, y: 793, w: 230, h: 48, label: 'LEGACY / REFORGE', centered: true, action: () => this.go('legacy') },
      { x: 276, y: 793, w: 230, h: 48, label: 'SETTINGS / BACKUP', centered: true, action: () => this.go('settings') },
      { x: 136, y: 866, w: 268, h: 46, label: '←  MAIN MENU', centered: true, action: () => this.go('title') },
    ], { base: { crew: op.rescuedCrew.length, renown: op.renown, facilities, signals: this.profile.discovery.found } });
  }
  private barracksScreen(): Screen {
    const op = this.profile.operations;
    if (this.page === 0) return this.menu('SQUAD DOCTRINE', [
      ...DOCTRINES.map((d, i) => this.row(206 + i * 125, d.name, d.desc, () => this.commit(selectDoctrine(this.profile, d.id), `${d.name} selected.`), d.color, op.doctrine === d.id ? 'selected' : 'normal', 75)),
      this.row(754, 'WEAPON ASPECTS →', 'Unlock sidegrades by mastering weapons', () => { this.page = 1; this.focus = 0; }),
      this.row(839, '← FIELD BASE', '', () => this.go('base'), '#8bb7c8', 'normal', 48),
    ], { panels: DOCTRINES.map((d, i) => ({ x: 50, y: 283 + i * 125, w: 440, h: 44, title: d.tradeoff, lines: [], accent: '#829ea9' })), info: ['Choose how you fight. Every doctrine has a tradeoff.'] });
    const mastery=op.mastery[this.profile.loadout] ?? {wins:0,kills:0,dodges:0};
    const buttons: MenuButton[] = ASPECTS.map((a, i) => this.row(218 + i * 101, a.name, op.unlockedAspects.includes(a.id) ? a.description : a.requirement,
      op.unlockedAspects.includes(a.id) ? () => this.commit(selectAspect(this.profile, a.id), `${a.name} selected.`) : undefined, '#ccbbef', op.aspect === a.id ? 'selected' : op.unlockedAspects.includes(a.id) ? 'normal' : 'locked', 78));
    buttons.push(this.row(725, 'FIRING RANGE', 'Try your loadout and doctrine. No cost or rewards.', () => this.startRun(0, firingRangeLevel(), 'trial', 'range')),
      this.row(811, '← DOCTRINES', '', () => { this.page = 0; this.focus = 0; }, '#8bb7c8', 'normal', 48));
    return this.menu('WEAPON ASPECTS', buttons, { info: [`${WEAPONS[this.profile.loadout].name}: ${mastery.wins}/3 wins • ${mastery.kills}/600 kills • ${mastery.dodges}/8 dodges`] });
  }
  private settingsScreen(): Screen {
    const buttons = [
      this.row(210, this.audio.muted ? 'SOUND OFF / M' : 'SOUND ON / M', 'Weapon, impact, discovery & interface cues', () => this.audio.toggle()),
      this.row(292, this.audio.musicMuted ? 'MUSIC OFF / N' : 'MUSIC ON / N', 'Adaptive biome and boss soundtrack', () => this.audio.toggleMusic()),
      this.row(374, this.renderer.reducedEffects ? 'EFFECTS / REDUCED' : 'EFFECTS / FULL', 'Reduce camera shake, hit flashes & animated menus', () => {
        this.renderer.reducedEffects = !this.renderer.reducedEffects;
        try { localStorage.setItem('tb.effects', this.renderer.reducedEffects ? 'reduced' : 'full'); } catch { /* optional */ }
      }),
      this.row(456, 'FULL SCREEN', 'Fit the game to your browser display', () => {
        if (typeof document !== 'undefined') {
          const promise = document.fullscreenElement ? document.exitFullscreen?.() : document.documentElement.requestFullscreen?.();
          void promise?.catch(() => this.purchaseNotice('Use your browser’s full-screen command.'));
        }
      }),
      this.row(538, 'EXPORT SAVE', 'Download a backup of all progress and discoveries', () => this.exportSave()),
      this.row(620, 'IMPORT SAVE', 'Preview a local backup before replacing progress', () => this.importSave()),
      this.row(702, 'SHARE MISSION CODE', 'Copy a reproducible operation and route seed', () => this.shareCode()),
      this.row(779, 'PLAY MISSION CODE', 'Free practice on a shared mission; no rewards.', () => this.playCode(), '#b4c8ed', 'normal', 48),
      this.row(849, '← FIELD BASE', '', () => this.go('base'), '#8bb7c8', 'normal', 48),
    ];
    return this.menu('SETTINGS', buttons, { info: [this.exportNotice || 'Steer: mouse / touch drag / A D. Overdrive: Space / E.'] });
  }
  private exportSave(): void {
    if (typeof document === 'undefined') return;
    const blob = new Blob([serializeProfile(this.profile)], { type: 'application/json' });
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = 'bridgehead-save.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.purchaseNotice('Save backup downloaded.');
  }
  private importSave(): void {
    if (typeof document === 'undefined') return;
    const picker = document.createElement('input'); picker.type = 'file'; picker.accept = '.json,application/json';
    picker.onchange = async () => {
      const file = picker.files?.[0]; if (!file) return;
      try {
        if (file.size > 2_000_000) throw new Error('File too large');
        const candidate = importProfile(await file.text());
        if (!window.confirm(`Import this save? It contains ${candidate.coins} coins and ${candidate.diamonds} diamonds. Export your current save first if you need to keep it.`)) return;
        // Run the same migration and validation used for every normal load.
        this.commit(candidate);
        this.purchaseNotice('Save imported. Welcome back.');
      } catch { this.purchaseNotice('Could not read this Bridgehead save.'); }
    };
    picker.click();
  }
  private shareCode(): void {
    const e = this.profile.operations.expedition;
    const code = encodeMissionCode({ operationId: e.route ?? 'supply', rank: this.profile.operations.renown, depth: e.active ? e.step + 1 : 1, seed: missionSeed(this.profile) });
    this.exportNotice = code;
    if (typeof navigator !== 'undefined' && navigator.clipboard) void navigator.clipboard.writeText(code).then(() => this.purchaseNotice('Mission code copied.')).catch(() => this.purchaseNotice(code));
  }
  private playCode(): void {
    if (typeof window === 'undefined') return;
    const code = window.prompt('Paste a Bridgehead mission code. Shared missions are free practice.');
    if (!code) return;
    const level = levelFromMissionCode(code);
    if (!level) { this.purchaseNotice('That mission code is not valid.'); return; }
    this.startRun(0, level, 'trial', 'shared');
  }
  private navTabs(names: string[]): MenuButton[] {
    const width = (W - 68 - (names.length - 1) * 6) / names.length;
    return names.map((name, i) => ({ x: 34 + i * (width + 6), y: 144, w: width, h: 42, label: name,
      centered: true, state: this.page === i ? 'selected' : 'normal', action: () => { this.page = i; this.focus = i; } }));
  }
  private contractsScreen(): Screen {
    const c = contractProgress(this.profile), op = this.profile.operations;
    return this.menu('CONTRACT BOARD', [
      ...CONTRACTS.map((def, i) => this.row(323 + i * 110, def.name, def.description,
        () => this.commit(selectContract(this.profile, def.id), 'Contract pinned. Complete it during a full battle.'), '#ffce9c',
        c.active && op.contract === def.id ? 'selected' : 'normal', 82)),
      this.row(774, '← FIELD BASE', '', () => this.go('base'), '#8bb7c8', 'normal', 48),
    ], { panels: [{ x: 34, y: 206, w: 472, h: 95, title: c.active ? `${c.name} / ${c.completed ? 'COMPLETED' : `${c.current}/${c.target}`}` : 'CHOOSE YOUR NEXT GOAL',
      lines: [c.active ? `${c.description} Reward: ${c.reward} coins. ${c.completed ? 'Choose a contract to start the next assignment.' : 'Retry freely; a loss never removes progress.'}` : 'Pin one contract before a mission. Rewards are claimed once per assignment; later goals become a little harder.'] }] });
  }
  private warTableScreen(): Screen {
    const p = this.profile, e = p.operations.expedition;
    const tabs = this.navTabs(['Expedition', 'Operations', 'Threat']);
    if (this.page === 2) return this.menu('THREAT CHARTER', [...tabs,
      ...['STANDARD PRESSURE', 'REINFORCED ARMOR / +7 ◈', 'FAST REINFORCEMENTS / +14 ◈', 'RIVAL OFFENSIVE / +21 ◈'].map((name, i) => this.row(239 + i * 115, name,
        ['Original chapter balance. Recommended for your first clear.', '+12% enemy health. Permanent damage upgrades still help.', '+24% enemy health and faster encounter pressure.', '+36% enemy health, faster enemies and boss attacks.'][i],
        () => this.commit(selectThreat(p, i), `Threat ${i} selected for future battles.`), '#ffc1a3', p.operations.threat === i ? 'selected' : 'normal', 83)),
      this.row(819, '← FIELD BASE', '', () => this.go('base'), '#8bb7c8', 'normal', 48),
    ], { panels: [{x:34,y:704,w:472,h:88,title:'CHOOSE YOUR PRESSURE',lines:['Optional threats reward successful full battles. You can always return to standard pressure.']}] });
    if (this.page === 1) {
      const unlocked = p.operations.rescuedCrew.includes('mara');
      const buttons = OPERATIONS.map((def, i) => this.row(206 + i * 95, def.name, def.description,
        unlocked ? () => this.startRun(Math.min(4, p.bestLevel), operationLevel(def.id, p.operations.renown), 'trial', def.id) : undefined,
        '#a6dce2', unlocked ? 'normal' : 'locked', 82));
      const echo = p.discovery.found.includes('void-signal');
      buttons.push(this.row(206 + OPERATIONS.length * 95, 'ECHO SENTINEL', echo ? 'Follow the signal into the hidden route.' : 'A distant transmission has not been answered.',
        echo ? () => this.startRun(4, echoBossLevel(p.operations.renown), 'trial', 'echo') : undefined, '#c3a9ff', echo ? 'normal' : 'locked', 82),
        this.row(681, 'COUNCIL SIEGE', p.operations.renown ? 'Commander trial: three officers, then the Council.' : 'Earn your first Renown to receive a promotion trial.', p.operations.renown ? () => this.startRun(4, councilSiegeLevel(p.operations.renown), 'trial', 'council') : undefined, '#e6b3e7', p.operations.renown ? 'normal' : 'locked', 82),
        this.row(819, '← FIELD BASE', '', () => this.go('base'), '#8bb7c8', 'normal', 48));
      return this.menu('SPECIAL OPERATIONS', [...tabs, ...buttons]);
    }
    const buttons: MenuButton[] = [...tabs];
    if (e.active && !e.route) {
      ROUTES.forEach((route, i) => {
        const unlocked = route.id !== 'recon' || p.operations.rescuedCrew.includes('ivo');
        buttons.push(this.row(452 + i * 85, route.name, unlocked ? `${route.description} Carry: ${route.perk}. Reserve +${route.bonus + e.step * 6} ◈.` : 'Rescue surveyor Ivo in Lifeline to chart this route.', unlocked ? () => {
          this.commit(chooseExpeditionRoute(this.profile, route.id)); this.launchExpedition();
        } : undefined, ['#b5dfad', '#ffb99d', '#bfb6f0'][i], unlocked ? 'normal' : 'locked', 69));
      });
    } else if (e.active && e.route) {
      buttons.push(this.row(475, 'RESUME SELECTED ROUTE', 'Your route choice and earned territory perks are saved.', () => this.launchExpedition(), '#afe6d7', 'normal', 76));
    } else {
      const unlocked = p.operations.rescuedCrew.includes('mara') && !e.escrow;
      buttons.push(this.row(475, 'BEGIN EXPEDITION', unlocked ? 'Three battles. Choose a route at each landmark.' : e.escrow ? 'Bank your secured reserve before beginning another.' : 'Rescue Mara by clearing Tidal Outpost.',
        unlocked ? () => this.commit(startExpedition(this.profile), 'Choose your first route.') : undefined, '#b4e5d2', unlocked ? 'normal' : 'locked', 76));
    }
    if (e.escrow > 0 && !e.route) buttons.push(this.row(730, `BANK RESERVE / ${e.escrow} ◈`, 'End the expedition and keep your reserve. Mission rewards are safe.', () => {
      const result = bankExpedition(this.profile); this.commit(result.profile, result.notices[0]); this.audio.play('research');
    }, '#ffd79e', 'normal', 65));
    buttons.push(this.row(819, '← FIELD BASE', '', () => this.go('base'), '#8bb7c8', 'normal', 48));
    return this.menu('WAR TABLE', buttons, { info: [nextGoal(p)], map: { step: e.step, route: e.routeHistory, seed: e.seed, bank: e.escrow } });
  }
  private launchExpedition(): void {
    const e = this.profile.operations.expedition;
    if (!e.active || !e.route) return;
    this.startRun(5 + e.step, expeditionLevel(e.step + 1, e.route, missionSeed(this.profile), this.profile.operations.renown), 'expedition', e.route);
  }
  private journalScreen(): Screen {
    const tabs = this.navTabs(['Signals', 'Activities', 'Builds', 'Crew']);
    const buttons = [...tabs]; const panels: NonNullable<Screen['panels']> = [];
    if (this.page === 0) {
      const entries = discoveryJournal(this.profile.discovery);
      const offset = Math.max(0, entries.length - 3 - this.journalOffset);
      entries.slice(offset,offset+3).forEach((note, i) => panels.push({x:34,y:212+i*173,w:472,h:158,title:`${note.status === 'found' ? '◆' : '◇'} ${note.title}`,lines:[note.body,note.hint],accent:note.status==='found'?'#a8e4d2':'#c4b8f0'}));
      if(entries.length>3)buttons.push({x:34,y:719,w:230,h:32,label:'← OLDER NOTES',centered:true,action:()=>{this.journalOffset=Math.min(entries.length-3,this.journalOffset+1);}}, {x:276,y:719,w:230,h:32,label:'NEWER NOTES →',centered:true,action:()=>{this.journalOffset=Math.max(0,this.journalOffset-1);}});
      buttons.push(this.row(762, `HINTS / ${['SUBTLE','DIRECT','EXPLICIT'][this.profile.discovery.hintLevel]}`, 'Choose how much the journal reveals.', () => {
        this.profile.discovery.hintLevel = (this.profile.discovery.hintLevel + 1) % 3; saveProfile(this.profile);
      }, '#c4b8f0', 'normal', 54));
    } else if (this.page === 1) {
      ACTIVITIES.forEach((a, i) => {
        const unlocked = a.id !== 'relay' || this.profile.discovery.found.includes('canyon-signal');
        buttons.push(this.row(226+i*122,a.name.toUpperCase(),`${a.description} Best ${this.profile.discovery.activityBest[a.id]}%.`,unlocked?()=>this.startActivity(a.id,false):undefined,'#a4dfdc',unlocked?'normal':'locked',89));
      });
      panels.push({x:34,y:612,w:472,h:133,title:'PRACTICE WITHOUT PENALTIES',lines:['Activities use your normal steering, auto-fire and Overdrive. Discovery rewards pay once; every replay is free.','Relay: follow LEFT, RIGHT, CENTER. No fast clicks or new controls.']});
    } else if (this.page === 2) {
      const all = [...this.profile.operations.archive].reverse();
      const builds = all.slice(this.archiveOffset,this.archiveOffset+4);
      if (!builds.length) panels.push({x:34,y:220,w:472,h:140,title:'YOUR BUILD SCRAPBOOK',lines:['Complete a battle to record your weapon, doctrine, field upgrades and combinations.']});
      builds.forEach((build,i) => panels.push({x:34,y:213+i*143,w:472,h:128,title:`${build.won?'★':'◇'} ${WEAPONS[build.weapon]?.name ?? build.weapon} / ${build.doctrine.toUpperCase()}`,lines:[`${build.levelId} • ${build.time.toFixed(1)}s • ${build.stars}★ • ${build.score} score`,build.synergies?.join(' + ') || build.upgrades.map(id=>id.toUpperCase()).join(' + ') || 'Standard field kit.']}));
      if(all.length>4)buttons.push({x:34,y:791,w:230,h:30,label:'← NEWER BUILDS',centered:true,action:()=>{this.archiveOffset=Math.max(0,this.archiveOffset-4);}}, {x:276,y:791,w:230,h:30,label:'OLDER BUILDS →',centered:true,action:()=>{this.archiveOffset=Math.min(all.length-4,this.archiveOffset+4);}});
    } else {
      CREW.forEach((crew,i)=>panels.push({x:34,y:212+i*142,w:472,h:127,title:`${this.profile.operations.rescuedCrew.includes(crew.id)?'◆':'◇'} ${crew.name} / ${crew.title}`,lines:[crew.facility,crew.description],accent:this.profile.operations.rescuedCrew.includes(crew.id)?'#a6e5d4':'#8c9caf'}));
    }
    buttons.push(this.row(829,'← FIELD BASE','',()=>this.go('base'),'#8bb7c8','normal',48));
    return this.menu('OBSERVATORY',buttons,{panels});
  }
  private legacyScreen(): Screen {
    const o=this.profile.operations, eligible=canReforge(this.profile);
    const buttons: MenuButton[]=[];
    LEGACIES.forEach((legacy,i)=>buttons.push(this.row(442+i*84,legacy.name,legacy.description,o.renown?()=>this.commit(selectLegacy(this.profile,legacy.id),'Legacy selected. Change it freely at base.'):undefined,'#c7b6f4',o.legacy===legacy.id?'selected':o.renown?'normal':'locked',67)));
    buttons.push(this.row(722,this.reforgeReview?'CONFIRM REFORGE':'REFORGE YOUR ARMY',eligible?(this.reforgeReview?'Earn Renown. Reset only expedition territory and temporary perks.':'Review what carries forward before you commit.'):'Clear the campaign and a fresh three-mission expedition.',eligible?()=>{
      if(!this.reforgeReview){this.reforgeReview=true;this.purchaseNotice('All purchases, currencies, crew and discoveries stay.');return;}
      const result=reforge(this.profile);this.commit(result.profile,`Renown ${result.profile.operations.renown} earned.`);this.reforgeReview=false;this.audio.play('prestige');
    }:undefined,'#dfb6ef',eligible?'normal':'locked',74));
    buttons.push(this.row(829,'← FIELD BASE','',()=>this.go('base'),'#8bb7c8','normal',48));
    return this.menu('COMMANDER LEGACY',buttons,{panels:[{x:34,y:204,w:472,h:209,title:`RENOWN ${o.renown} / ${o.reforges} REFORGES`,lines:[
      'A voluntary new expedition with remixed enemies and a freely chosen legacy benefit.',
      'KEEP: coins, diamonds, training, research, loadouts, crew, chapter access, records and discoveries.',
      'RESET: this expedition’s territory, route choices and temporary territory perks.',
      'Each Reforge needs another completed expedition. No permanent upgrade is erased.',
    ]}]});
  }
  private startActivity(kind: ActivityKind, practice: boolean): void {
    this.activity = new Activity(kind,this.profile.discovery.activityBest[kind]);this.activityPractice=practice;
    this.activitySettled=false;this.activityPaused=false;this.scene='activity';this.focus=0;
  }
  private updateActivity(dt:number,input:Input):void {
    const activity=this.activity;if(!activity){this.go('journal');return;}
    const click=input.consumeClick();
    if(input.consume('autoPause'))this.activityPaused=true;
    const toggledPause=input.consume('pause')||(click&&click.x>=456&&click.x<=504&&click.y>=18&&click.y<=66);
    if(toggledPause)this.activityPaused=!this.activityPaused;
    if(input.consume('back')){this.go('journal');this.page=1;input.clearEdges();return;}
    if(this.activityPaused){
      if(!toggledPause&&(input.consume('confirm')||click)){this.activityPaused=false;input.clearEdges();}
    }else if(activity.status==='playing'){
      if(click&&click.y>=883&&click.y<=943&&click.x>=278&&click.x<=520)activity.activateOverdrive();
      activity.update(dt,input);
    }else{
      if(!this.activitySettled&&activity.result){
        recordActivityResult(this.profile.discovery,activity.result);
        if(activity.result.success&&!this.activityPractice){const claim=`activity:${activity.kind}`;if(!this.profile.rewardClaims.includes(claim)){this.profile.rewardClaims.push(claim);this.profile.coins+=12;this.purchaseNotice('Discovery recorded. +12 coins.');}}
        if(activity.result.discoveryId)recordDiscovery(this.profile.discovery,activity.result.discoveryId);
        saveProfile(this.profile);this.activitySettled=true;
      }
      const selected=(click?.x ?? input.pointerX ?? -1)>=100&&(click?.x ?? input.pointerX ?? -1)<=440 ? (click?.y ?? input.pointerY ?? -1)>=610&&(click?.y ?? input.pointerY ?? -1)<=680 ? 0 : (click?.y ?? input.pointerY ?? -1)>=710&&(click?.y ?? input.pointerY ?? -1)<=780 ? 1 : -1 : -1;
      if(input.pointerActive&&selected>=0)this.focus=selected;
      if(input.consume('navDown')||input.consume('navUp')||input.consume('navLeft')||input.consume('navRight'))this.focus=1-this.focus;
      if((click&&selected>=0)||(!click&&input.consume('confirm'))){
        if((click?selected:this.focus)===0){activity.reset();this.activitySettled=false;this.focus=0;}
        else {this.go('journal');this.page=1;}
        input.clearEdges();
      }
    }
    input.setCursor?.(activity.status==='playing'?'crosshair':'pointer');
    for(const event of new Set(activity.audioEvents))this.audio.play(event);activity.audioEvents.length=0;
    this.audio.update(!this.activityPaused&&activity.status==='playing',activity.kind==='convoy'?'canyon':'ocean');
  }

  // ---- purchases ---------------------------------------------------------

  private go(scene: Scene): void {
    this.scene = scene;
    this.focus = scene === 'title' ? 2 : 0;
    if (scene === 'shop') this.shopTab = 0;
    this.page = 0; this.reforgeReview = false; this.journalOffset=0; this.archiveOffset=0;
  }

  private buyUpgrade(id: keyof Profile['upgrades']): void {
    const def = UPGRADES.find((u) => u.id === id)!;
    const level = this.profile.upgrades[id];
    if (level >= tierCap(def, this.profile.armoryTier)) return;
    const cost = upgradeCost(def, level);
    if (this.profile.coins < cost) { this.purchaseNotice(`Need ${cost - this.profile.coins} more coins.`); return; }
    this.profile.coins -= cost;
    this.profile.upgrades[id]++;
    this.audio.play('upgrade');
    this.purchaseNotice(`${def.name} rank ${this.profile.upgrades[id]} installed.`);
    saveProfile(this.profile);
  }

  private unlockTier(): void {
    const next = ARMORY_TIERS[this.profile.armoryTier + 1];
    if (!next) return;
    if (this.profile.diamonds < next.cost) { this.purchaseNotice(`Need ${next.cost - this.profile.diamonds} more diamonds. Clear or master missions.`); return; }
    this.profile.diamonds -= next.cost;
    this.profile.armoryTier++;
    this.audio.play('research');
    this.purchaseNotice(`${next.name} unlocked. ${next.perk.split(' • ')[0]}.`);
    saveProfile(this.profile);
  }

  private buyOrEquipWeapon(id: string, price: number): void {
    if (this.profile.unlockedWeapons.includes(id)) {
      this.profile.loadout = id;
      this.purchaseNotice(WEAPONS[id].name + ' equipped.');
      saveProfile(this.profile);
      return;
    }
    const entry = WEAPON_SHOP.find(w => w.id === id);
    if (!entry || (entry.tier ?? 0) > this.profile.armoryTier) return;
    if (this.profile.coins < price) { this.purchaseNotice(`Need ${price - this.profile.coins} more coins.`); return; }
    this.profile.coins -= price;
    this.profile.unlockedWeapons.push(id);
    this.audio.play('upgrade');
    this.purchaseNotice(WEAPONS[id].name + ' unlocked and equipped.');
    this.profile.loadout = id;
    saveProfile(this.profile);
  }

  private buyConsumable(id: 'shield' | 'reinforce' | 'coin2x', price: number): void {
    if (this.profile.coins < price) { this.purchaseNotice(`Need ${price - this.profile.coins} more coins.`); return; }
    this.profile.coins -= price;
    this.profile.consumables[id]++;
    this.purchaseNotice('Packed. Used automatically on your next run.');
    saveProfile(this.profile);
  }

  private buyOrEquipCosmetic(id: string, price: number): void {
    if (this.profile.ownedCosmetics.includes(id)) {
      this.profile.cosmetic = id;
      saveProfile(this.profile);
      return;
    }
    if (this.profile.coins < price) { this.purchaseNotice(`Need ${price - this.profile.coins} more coins.`); return; }
    this.profile.coins -= price;
    this.profile.ownedCosmetics.push(id);
    this.profile.cosmetic = id;
    saveProfile(this.profile);
  }

  private purchaseNotice(text: string): void { this.notice = text; this.noticeTimer = 3; }

  // expose for debugging
  get debugProfile(): Profile {
    return this.profile;
  }
}
