import { REALMS, type RealmLevel } from './realms';
export interface StoryImage {
  id: string; major: number; order: number; realm: string; caption: string;
  src: string; fallbackSrc: string; sourceName: string;
}
const catalog: StoryImage[] = [];
export function realmStoryLabel(level: RealmLevel): string {
  if(level.stage==='半圣')return `${level.name}半圣`;
  if(level.stage==='九转巅峰')return `斗尊巅峰${level.name}`;
  if(level.major==='斗之气')return `斗之气${level.name}`;
  return level.major==='斗帝'?'斗帝':`${level.name}${level.major}`;
}
const normalize=(s:string)=>s.replace(/[\s·・]/g,'').replace(/至/g,'到');
const names=['斗之气','斗者','斗师','大斗师','斗灵','斗王','斗皇','斗宗','斗尊','半圣','斗圣','斗帝'];
function number(text:string):number {return '一二三四五六七八九'.indexOf(text)+1 || Number(text);}
export function imageMatchesLevel(image: Pick<StoryImage,'major'|'realm'>,level:RealmLevel):boolean {
  const major=level.stage==='半圣'?'半圣':level.major;
  if(names[image.major]!==major)return false;
  const label=normalize(image.realm),current=normalize(realmStoryLabel(level));
  if(label===current)return true;
  const range=/^(斗之气)?([一二三四五六七八九1-9])到([一二三四五六七八九1-9])(段|星|转)(.*)$/.exec(label);
  if(range){
    if(range[1] && major!=='斗之气')return false;
    if(range[4]==='星' && (level.stage || range[5]!==major))return false;
    if(range[4]==='段' && major!=='斗之气')return false;
    if(range[4]==='转' && level.stage!=='九转巅峰')return false;
    const value=number(level.name[0]!);return value>=number(range[2]!)&&value<=number(range[3]!);
  }
  return false;
}
export function imagesForLevel(level:RealmLevel):StoryImage[] {
  return catalog.filter(image=>imageMatchesLevel(image,level));
}
export function readableLevelIndex(requested:number,current:number):number {
  return Math.max(0,Math.min(REALMS.length-1,Math.floor(Number.isFinite(current)?current:0),Math.floor(Number.isFinite(requested)?requested:0)));
}
