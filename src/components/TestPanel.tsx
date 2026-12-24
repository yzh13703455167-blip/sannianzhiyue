import {useState} from 'react';
import {IS_TEST} from '../config/variant';
import {REALMS} from '../data/realms';
import {realmStoryLabel} from '../data/storyImages';
import {sumExp} from '../domain/stats';
import {levelForExp} from '../domain/realm';
import type {TrainRecord} from '../domain/records';
interface Props {
 records:TrainRecord[];
 onJump:(targetExp:number)=>number|null;
 onReset:()=>void;
 onDebug:()=>void;
 onStory:()=>void;
 onPreviewEnergy:()=>void;
}
/** Visible developer controls, compiled into the isolated test variant only. */
export function TestPanel({records,onJump,onReset,onDebug,onStory,onPreviewEnergy}:Props){
 const current=levelForExp(sumExp(records));
 const [picked,setPicked]=useState('2'),[message,setMessage]=useState('');
 const fast=new URLSearchParams(window.location.search).get('fastclock')==='1'||localStorage.getItem('fastclock')==='1';
 function switchLevel(index:number){
  const level=REALMS[index];if(!level)return;
  onReset();if(level.startExp>0)onJump(level.startExp);
  setPicked(String(index));setMessage(`测试进度已设为${realmStoryLabel(level)}，现在可以打开回忆录验收。`);
 }
 return <section className="panel test-panel" aria-label="测试版工具">
  <div className="test-panel__head"><h2 className="panel__title">开发者验收</h2><span className="test-panel__badge">仅测试版</span></div>
  <p className="panel__note">这里可直接切换任意境界。切换会重置本测试账号的修炼记录；正式数据不受影响。</p>
  <div className="study-form-row">
   <select aria-label="开发者选择境界" value={picked} onChange={e=>setPicked(e.target.value)}>{REALMS.map(level=><option key={level.id} value={level.index}>{realmStoryLabel(level)}</option>)}</select>
   <button type="button" className="btn btn--primary" onClick={()=>switchLevel(Number(picked))}>设为所选境界</button>
  </div>
  <div className="chips" aria-label="素材验收快捷境界">{[2,3,7,8,9].map(index=><button type="button" className="chip" key={index} onClick={()=>switchLevel(index)}>{realmStoryLabel(REALMS[index]!)}</button>)}</div>
  <div className="btn-row">
   <button type="button" className="btn" onClick={onStory}>查看当前回忆录</button>
   <button type="button" className="btn" onClick={onDebug}>加减经验</button>
   <button type="button" className="btn" onClick={onPreviewEnergy}>预览聚气动画</button>
  </div>
  <p className="panel__note">聚气预览不增加经验，也不更改修炼记录。</p>
  <p className="test-panel__hint">当前：{realmStoryLabel(current)} · {sumExp(records).toLocaleString('zh-CN')} EXP</p>
  <label className="account-form__remember"><input type="checkbox" aria-label="一秒计时验收" checked={fast} onChange={e=>{const url=new URL(window.location.href);if(e.target.checked)url.searchParams.set('fastclock','1');else{url.searchParams.delete('fastclock');localStorage.removeItem('fastclock');}window.history.replaceState(null,'',url);setMessage(e.target.checked?'已启用：下一轮修炼用1秒完成，仅供测试。':'已恢复正常计时，从下一轮生效。');}} />一秒完成一轮修炼（下一轮生效）</label>
  <p className="panel__note">账号同步：用测试专用账号注册，再到另一浏览器打开同一个测试网址登录。测试账号、存档及榜单与正式版隔离。</p>
  {message&&<p className="test-panel__message" role="status">{message}</p>}
 </section>;
}
export function TestBanner(){return IS_TEST?<div className="test-banner" role="note"><b>开发测试版</b><span>可切境界、加减经验、一秒验收 · 独立测试账号</span></div>:null;}
