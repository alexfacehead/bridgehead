import { App } from '../src/state/app';
import { defaultProfile, loadProfile } from '../src/meta/profile';
import { startExpedition, chooseExpeditionRoute, reforge } from '../src/meta/operations';
import { operationLevel, firingRangeLevel, expeditionLevel } from '../src/levels/operations';
import { councilSiegeLevel } from '../src/levels/council';
import { Activity } from '../src/game/discovery';
import { Renderer } from '../src/render/renderer';
import { Input } from '../src/engine/input';
import type { Screen } from '../src/ui/screen';

function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
const storage = new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,value:string)=>storage.set(key,value)},configurable:true});
const controller=new App(null as any), app=controller as any;
const edges=new Set<string>();let click:{x:number;y:number;type:string}|null=null;
const controls={left:false,right:false,pointerActive:false,pointerDown:false,pointerType:'mouse',pointerX:270,pointerY:0,
  consume:(key:string)=>edges.delete(key),consumeClick:()=>{const result=click;click=null;return result;},clearEdges:()=>{edges.clear();click=null;},setCursor:()=>{}} as Input;
function frame():void {controller.update(1/60,controls);}
function action(name:string):void {const screen:Screen=app.buildScreen();const b=screen.buttons.find(b=>b.label.includes(name)&&b.action);assert(b,'Action available: '+name);b.action!();frame();}

// Navigate a real application sequence; persistence, rewards and route state
// must agree, rather than merely testing isolated pure helpers again.
app.go('base');frame();action('BARRACKS');action('RUNNER');
assert(controller.debugProfile.operations.doctrine==='runner','base doctrine action reaches combat configuration');
action('WEAPON ASPECTS');
assert(app.buildScreen().buttons.some((b:any)=>b.label==='NEEDLE'&&!b.action),'unearned aspects are visibly locked');
app.go('contracts');frame();action('HUNTER');
assert(controller.debugProfile.operations.contractActive,'contract menu pins a persistent goal');
app.startRun(0);app.world.status='won';app.world.time=65;app.world.kills=200;app.world.damageTaken=0;app.world.coinsEarned=25;
app.endRun('won');const paid=controller.debugProfile.coins,wins=controller.debugProfile.wins;
assert(controller.debugProfile.operations.rescuedCrew.includes('mara'),'first campaign clear opens the expedition facility');
assert(controller.debugProfile.operations.contractCompleted,'combat results complete the selected contract');
app.endRun('won');assert(controller.debugProfile.coins===paid&&controller.debugProfile.wins===wins,'duplicated result cannot award coins or wins');
assert(loadProfile().operations.doctrine==='runner','expanded state reloads through ordinary save path');

const inventory=controller.debugProfile.consumables;inventory.shield=2;inventory.reinforce=2;inventory.coin2x=2;
const before=JSON.stringify(inventory);app.startRun(0,firingRangeLevel(),'trial','range');
assert(JSON.stringify(controller.debugProfile.consumables)===before,'range launch never consumes packed supplies');
app.world.status='won';app.endRun('won');assert(controller.debugProfile.coins===paid&&controller.debugProfile.wins===wins,'range finish cannot farm rewards or milestones');

app.startRun(1,operationLevel('lifeline'),'trial','lifeline');app.world.status='won';app.world.time=38;app.world.coinsEarned=4;
app.profile.discovery.found.push('rescue-surveyor');app.endRun('won');
assert(controller.debugProfile.operations.rescuedCrew.includes('ivo'),'successful operation connects the journal to rescued crew');
assert(controller.debugProfile.wins===wins,'short operation cannot farm three-win diamond milestones');
const trialClaims=controller.debugProfile.rewardClaims.filter(id=>id==='operation:lifeline:clear').length;
app.startRun(1,operationLevel('lifeline',4,324),'trial','lifeline');app.world.status='won';app.world.coinsEarned=50;app.endRun('won');
assert(controller.debugProfile.rewardClaims.filter(id=>id==='operation:lifeline:clear').length===trialClaims,'seed or rank cannot create new first-clear claims');
assert(app.coinsAwarded<=8,'repeat short mission has bounded salvage');

app.profile=startExpedition(controller.debugProfile);app.profile=chooseExpeditionRoute(app.profile,'supply');
app.startRun(5,expeditionLevel(1,'supply',42),'expedition','supply');app.world.status='won';app.world.kills=60;app.world.coinsEarned=6;app.endRun('won');
assert(controller.debugProfile.operations.expedition.step===1,'expedition result reaches its landmark');
assert(app.buildScreen().buttons[0].label.includes('WAR TABLE'),'bank or push is the first action after expedition');
assert(!app.buildScreen().buttons.some((b:any)=>b.label.includes('Retry')),'settled expedition leg cannot be replayed through results');
app.go('warTable');frame();assert(app.buildScreen().buttons.some((b:any)=>b.label.includes('BANK RESERVE')&&b.action),'banking becomes available exactly between missions');

// Activity pause and result selection use the same input arbitration as menus.
app.startActivity('salvage',false);click={x:480,y:43,type:'mouse'};frame();
assert(app.activityPaused,'clicking activity pause remains paused for the next frame');
const frozen=app.activity.time;frame();assert(app.activity.time===frozen,'activity stops time while paused');
edges.add('confirm');frame();assert(!app.activityPaused,'Enter resumes activity');
app.activity.status='won';app.activity.result={kind:'salvage',score:100,stars:3,success:true,perfect:true,seconds:12,discoveryId:'salvage-complete'};
frame();const activityPaid=controller.debugProfile.coins;
assert(controller.debugProfile.rewardClaims.includes('activity:salvage'),'activity first reward claims persist');
frame();assert(controller.debugProfile.coins===activityPaid,'finished activity cannot repay every frame');
click={x:20,y:650,type:'mouse'};frame();assert(app.activity.status==='won','outside result click does not choose a button');
edges.add('navDown');frame();edges.add('confirm');frame();assert(app.scene==='journal'&&app.page===1,'keyboard result focus returns to Activities');

// Canvas smoke checks exercise every menu and new scene without browser state.
// Bounds checks catch inaccessible controls at the portrait canvas edges.
let font='12px sans-serif';const gradient={addColorStop:()=>{}};
const ctx=new Proxy({measureText:(value:string)=>({width:value.length*(parseFloat(font.match(/[\d.]+px/)?.[0]??'12'))*.55}),createLinearGradient:()=>gradient,createRadialGradient:()=>gradient},
 {get:(target,key)=>key==='font'?font:key in target?(target as any)[key]:(...args:any[])=>{for(const value of args)assert(typeof value!=='number'||Number.isFinite(value),'renderer emits only finite coordinates');},set:(_target,key,value)=>{if(key==='font')font=value;return true;}}) as unknown as CanvasRenderingContext2D;
app.profile.discovery.found=['ocean-signal','canyon-signal','relay-complete','void-signal','echo-defeated','rescue-surveyor','escort-convoy','recon-scan','salvage-complete','convoy-complete'];
app.profile.operations.renown=1;
for(const scene of ['title','base','barracks','contracts','warTable','journal','legacy','settings','shop','levelSelect','results']){
 app.go(scene);for(let page=0;page<(scene==='journal'?4:scene==='warTable'?3:scene==='barracks'?2:1);page++){
  app.page=page;frame();const screen:Screen=app.buildScreen();
  for(const b of screen.buttons){assert(b.x>=0&&b.y>=0&&b.x+b.w<=540&&b.y+b.h<=940,`${scene} button stays in portrait bounds: ${b.label}`);}
  for(const panel of screen.panels??[])assert(panel.y>=0&&panel.y+panel.h<=940,`${scene} panel stays in portrait bounds`);
  controller.render(ctx);
  if(scene==='journal'&&page===0){app.journalOffset=100;frame();for(const panel of app.buildScreen().panels??[])assert(panel.y+panel.h<=940,'older notes stay paged and visible');controller.render(ctx);}
 }
}
for(const kind of ['relay','salvage','convoy'] as const){const a=new Activity(kind);new Renderer().drawActivity(ctx,a,false,false);}
const range=firingRangeLevel();app.startRun(0,range,'trial','range');controller.render(ctx);
app.world.status='fieldChoice';app.world.fieldChoices=(await import('../src/game/upgrades')).FIELD_UPGRADES.slice(-3);controller.render(ctx);

// Council is a real, finite trial with three distinct officers and readable windups.
const council=councilSiegeLevel(1);
assert(council.events.filter(e=>e.type==='miniboss').length===3&&council.events.some(e=>e.type==='boss'),'promotion trial includes three officers and the Council');
console.log('Application integration: connected menus, contracts/crew, reward guards, expedition banking, activity input, save reload and rendering bounds passed.');
