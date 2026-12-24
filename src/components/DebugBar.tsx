import { useState } from 'react';
import { MAX_DEBUG_EXP } from '../domain/debugMode';
interface Props {
  exp: number; debugExp: number;
  onAdd: (amount: number) => boolean;
  onWithdraw: (amount: number) => number;
  onClose: () => void;
}
export function DebugBar({ exp, debugExp, onAdd, onWithdraw, onClose }: Props) {
  const [value, setValue] = useState('2000');
  const [message, setMessage] = useState('');
  const amount = Number(value);
  const valid = value.trim() !== '' && Number.isSafeInteger(amount) && amount > 0 && amount <= MAX_DEBUG_EXP;
  return <section className="debug-bar debug-panel" aria-label="调试工具">
    <div className="debug-panel__head"><h2>调试工具</h2><button type="button" className="debug-bar__btn" onClick={onClose}>关闭</button></div>
    <p>累计 {exp.toLocaleString('zh-CN')} EXP · 可撤回调试经验 {debugExp.toLocaleString('zh-CN')} EXP</p>
    <label className="debug-panel__field">经验数值<input aria-label="调试经验数值" type="number" inputMode="numeric" min={1} max={MAX_DEBUG_EXP} step={1} value={value} onChange={e => { setValue(e.target.value); setMessage(''); }} /></label>
    <div className="debug-panel__actions">
      <button type="button" className="btn btn--primary" disabled={!valid} onClick={() => setMessage(onAdd(amount) ? `已获得 ${amount.toLocaleString('zh-CN')} 调试经验。` : '数值无效，未修改经验。')}>获得经验</button>
      <button type="button" className="btn" disabled={!valid || amount > debugExp} onClick={() => setMessage(onWithdraw(amount) ? `已撤回 ${amount.toLocaleString('zh-CN')} 调试经验。` : '未能撤回，请检查可撤回余额。')}>撤回经验</button>
      <button type="button" className="btn" disabled={debugExp <= 0} onClick={() => setMessage(onWithdraw(debugExp) ? '已撤回全部调试经验。' : '没有可撤回的调试经验。')}>全部撤回</button>
    </div>
    <p>仅撤回调试记录，保留真实学习经验。撤回后境界按剩余经验重算；操作前自动保存快照。</p>
    {!valid && <p role="alert">请输入 1–{MAX_DEBUG_EXP.toLocaleString('zh-CN')} 的整数。</p>}
    {message && <p role="status">{message}</p>}
  </section>;
}
