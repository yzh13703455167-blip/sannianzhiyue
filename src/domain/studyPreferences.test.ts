import { describe, it, expect } from 'vitest';
import {defaultStudySettings,normalizeStudySettings,mergeStudySettings,categoryFor,scheduledDay,dailyPlansForDate} from './studySettings';
import {docFromRecords,mergeDocs} from './cloud/doc';
import {completedDailyPlanIds,createPlannedFocusSession,finishFocus,focusRecord} from './focusSession';
import {focusSummary} from './focusStats';
import type {TrainRecord} from './records';
const old={version:1,categories:[{id:'cat_default',name:'背单词',aliases:[],archived:false,order:0,updatedAt:0}]};
const record:TrainRecord={id:'old',date:'2026-11-16',timestamp:1794800000000,type:'custom',label:'背单词',categoryId:'cat_default',words:25,exp:250,expPerWord:10,unit:'分钟',focusSeconds:1500,focusCompleted:true};
describe('修炼分类预设迁移与删除兼容',()=>{
 it('新用户有番茄钟、背单词两个预设，番茄钟排第一',()=>{expect(defaultStudySettings().categories.map(c=>c.name)).toEqual(['番茄钟','背单词']);});
 it('旧用户补齐预设，旧背单词ID和历史归属不变，迁移幂等',()=>{const s=normalizeStudySettings(old);expect(s.categories.map(c=>c.name)).toEqual(['番茄钟','背单词']);expect(categoryFor(record,s)?.id).toBe('cat_default');expect(normalizeStudySettings(s)).toEqual(s);});
 it('保留旧自定义类别、别名与改名记录，现有同名预设不重复',()=>{const s=normalizeStudySettings({...old,categories:[{...old.categories[0],name:'英语',aliases:['背单词'],updatedAt:12},{id:'own',name:'番茄钟',aliases:[],archived:false,order:1,updatedAt:13}]});expect(s.categories.filter(c=>c.name==='番茄钟')).toHaveLength(1);expect(s.categories.some(c=>c.name==='背单词')).toBe(true);expect(categoryFor(record,s)?.name).toBe('英语');});
 it('删除预设后刷新、备份与旧设备云合并都不会复活',()=>{const s=normalizeStudySettings(old),deleted={...s,categories:s.categories.map(c=>({...c,archived:true,updatedAt:42}))};expect(normalizeStudySettings(deleted).categories.every(c=>c.archived)).toBe(true);expect(mergeStudySettings(deleted,normalizeStudySettings(old)).categories.every(c=>c.archived)).toBe(true);expect(mergeStudySettings(deleted,s)).toEqual(mergeStudySettings(s,deleted));});
 it('用户主动调整分类顺序后不会被再次套用默认顺序',()=>{const s=defaultStudySettings();s.categories.reverse().forEach((c,i)=>{c.order=i;c.updatedAt=10;});expect(normalizeStudySettings(s).categories.map(c=>c.name)).toEqual(['背单词','番茄钟']);});
 it('修行录列出零时长分类，删除分类的历史时长仍保留',()=>{const s=normalizeStudySettings(old);s.categories.find(c=>c.id==='cat_default')!.archived=true;s.categories.push({id:'math',name:'数学',aliases:[],archived:false,order:3,updatedAt:1});const f=focusSummary([record],'2026-11-16',s);expect(f.categoryDetails.map(c=>[c.label,c.minutes])).toEqual([['番茄钟',0],['数学',0],['背单词',25]]);expect(f.totalMinutes).toBe(25);expect(record.label).toBe('背单词');});
 it('修行录所有分类不再被图表的“其他”分组吞掉',()=>{const s=defaultStudySettings();for(let i=0;i<8;i++)s.categories.push({id:`x${i}`,name:`科目${i}`,aliases:[],archived:false,order:i+2,updatedAt:1});expect(focusSummary([],'2026-11-16',s).categoryDetails).toHaveLength(10);});
 it('旧分类已达上限时补齐预设也不丢任何原分类，预设ID冲突会避让',()=>{const categories=Array.from({length:200},(_,i)=>({id:i===0?'cat_default':i===1?'cat_default_preset_1':`old_${i}`,name:`自定义${i}`,aliases:[],archived:false,order:i,updatedAt:1}));const s=normalizeStudySettings({version:1,categories});expect(s.categories).toHaveLength(202);expect(new Set(s.categories.map(c=>c.id)).size).toBe(202);expect(normalizeStudySettings(s)).toEqual(s);for(const c of categories)expect(s.categories.find(x=>x.id===c.id)?.name).toBe(c.name);});
});

it('日计划限制在从今天起的三个日历日，跨月也正常', () => {
 const today = '2026-11-30';
 expect(['2026-11-29','2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-11-31']
   .map(date => scheduledDay(date, today))).toEqual([false,true,true,true,false,false]);
});

it('时间可选，随存档合并保留，计划按日期与时间排序', () => {
 const date = '2026-11-26';
 const base = {id:'dayplan-old',title:'旧计划',date,categoryId:'cat_default',categoryName:'背单词',minutes:25,updatedAt:1};
 const input = [
   base,
   {...base,id:'dayplan-late',startTime:'20:15'},
   {...base,id:'dayplan-first',startTime:'00:00'},
   {...base,id:'dayplan-invalid',startTime:'24:07'},
   {...base,id:'dayplan-next',date:'2026-11-27',startTime:'09:00'},
 ];
 const settings = normalizeStudySettings({...defaultStudySettings(),dailyPlans:input});
 const merged = mergeStudySettings(defaultStudySettings(),settings);
 const today = dailyPlansForDate(merged.dailyPlans,date);
 expect(today.slice(0,2).map(plan=>[plan.id,plan.startTime])).toEqual([['dayplan-first','00:00'],['dayplan-late','20:15']]);
 expect(today.slice(2).every(plan=>!('startTime' in plan))).toBe(true);
 const cleared = normalizeStudySettings({...settings,dailyPlans:[{...base,id:'dayplan-late',updatedAt:2}]});
 expect(mergeStudySettings(settings,cleared).dailyPlans?.find(plan=>plan.id==='dayplan-late')?.startTime).toBeUndefined();
});

it('两台设备独立新增计划会合并，删除记录不会被旧存档复活', () => {
 const legacy = {id:'legacy',title:'旧约定',startDate:'2026-11-22',endDate:'2026-12-22',kind:'minutes' as const,dailyTarget:45,updatedAt:1};
 const base = normalizeStudySettings({...old,plan:legacy,planUpdatedAt:1});
 const first = {id:'dayplan-first',title:'英语',date:'2026-11-22',categoryId:'cat_default',categoryName:'背单词',minutes:25,updatedAt:2};
 const second = {...first,id:'dayplan-second',title:'数学',updatedAt:3};
 const a = {...base,agreements:[{...legacy,id:'agreement-a'}],dailyPlans:[first]};
 const b = {...base,agreements:[{...legacy,id:'agreement-b'}],dailyPlans:[second,{...first,removed:true as const,updatedAt:4}]};
 const merged = mergeStudySettings(a,b);
 expect(merged.plan).toEqual(legacy);
 expect(merged.agreements?.map(p=>p.id)).toEqual(['agreement-a','agreement-b']);
 expect(merged.dailyPlans?.filter(p=>!p.removed)).toEqual([second]);
 expect(mergeStudySettings(b,a)).toEqual(merged);
});

it('两台设备都完成同一个预约时，云端按同一条修炼记录结算', () => {
 const plan = {id:'dayplan-once',title:'数学',date:'2026-11-22',categoryId:'cat_default',categoryName:'背单词',minutes:25,updatedAt:1};
 const start = new Date('2026-11-22T12:00:00').getTime();
 const a = createPlannedFocusSession(plan, start);
 const b = createPlannedFocusSession(plan, start+1000);
 expect(focusRecord(a,false,start+60_000)).toBeNull();
 expect(focusRecord(finishFocus(a,start+60_000),true)).toBeNull();
 const recordA = focusRecord(finishFocus(a,start+a.durationMs),true)!;
 const recordB = focusRecord(finishFocus(b,start+1000+b.durationMs),true)!;
 expect(recordA).toMatchObject({sessionId:plan.id,categoryId:'cat_default',label:'数学',exp:250,focusCompleted:true});
 const metadata = { epoch: 1, epochAt: 0, device: 'test' };
 const records = mergeDocs(docFromRecords([recordA],metadata),docFromRecords([recordB],metadata)).records;
 expect(records).toHaveLength(1);
 expect(completedDailyPlanIds(records)).toEqual(new Set([plan.id]));
});
