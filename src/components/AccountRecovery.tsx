import { useEffect, useState } from 'react';
import type { PasswordAccountControl } from '../hooks/usePasswordAccount';
import { loadCloudConfig } from '../domain/cloud/local';

export function AccountRecovery({control, connected, showNewRecoveryCode}: {
  control: PasswordAccountControl;
  connected: boolean;
  showNewRecoveryCode: boolean;
}) {
  const [open,setOpen]=useState(false), [code,setCode]=useState(''), [phone,setPhone]=useState(''), [password,setPassword]=useState(''), [confirm,setConfirm]=useState(''), [identifier,setIdentifier]=useState(''), [error,setError]=useState('');
  useEffect(() => {
    const show = connected && showNewRecoveryCode;
    setOpen(show);
    setCode(show ? loadCloudConfig()?.secret ?? '' : '');
    setPhone('');
    setPassword('');
    setConfirm('');
    setError('');
  }, [control.account?.id, connected, showNewRecoveryCode]);
  if (connected) return <div className="account-recovery">
    <p className="study-help">{control.account?.phoneMasked ? `已绑定手机号 ${control.account.phoneMasked}（未进行短信验证）` : '旧账号尚未绑定手机号，原用户名和密码仍可登录。'}</p>
    {!control.account?.phoneMasked && <form className="account-form" onSubmit={async e=>{e.preventDefault();if(await control.bindPhone(phone,password)){setPassword('');setPhone('');}}}>
      <label>绑定手机号<input aria-label="绑定手机号" type="tel" autoComplete="tel-national" value={phone} onChange={e=>setPhone(e.target.value)} required placeholder="11位中国大陆手机号" /></label>
      <label>验证账号密码<input aria-label="绑定验证密码" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required /></label>
      <button className="btn" disabled={control.busy}>绑定手机号并启用密码找回</button>
    </form>}
    <button type="button" className="btn" onClick={()=>{setOpen(!open);setCode(open?'':loadCloudConfig()?.secret??'');}}> {open?'收起恢复码':'查看并保存恢复码'} </button>
    {open && <div className="account-card__confirm">
      <p>请把恢复码保存在密码管理器或另一处安全位置。密码忘记后，可用它重置。知道手机号无法代替恢复码；两者都遗失时无法自动找回。</p>
      {!control.account?.recoveryReady && <p>此旧账号需先在上方绑定手机号，才能使用密码找回。</p>}
      <code className="account-recovery__code">{code || '请重新登录后查看'}</code>
      <p className="study-help">恢复码等同账号控制权，请勿发给别人或公开截图。</p>
      <button type="button" className="btn" disabled={!code} onClick={()=>{
        const blob=new Blob([`三年之约账号恢复码\n用户名：${control.account?.username}\n手机号：${control.account?.phoneMasked??'未绑定'}\n恢复码：${code}\n\n此文件可用于重置密码，请妥善保管，不要分享。`],{type:'text/plain;charset=utf-8'});
        const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='三年之约-账号恢复码.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      }}>下载恢复码</button>
    </div>}
  </div>;
  return <div className="account-recovery">
    <button type="button" className="study-link" onClick={()=>{setOpen(!open);setError('');control.clearMessage();}}>忘记密码？使用恢复码找回</button>
    {open && <form className="account-form account-card__confirm" onSubmit={async e=>{
      e.preventDefault();setError('');if(password!==confirm){setError('两次新密码不一致');return;}
      if(await control.recoverPassword(identifier,code,password)){setOpen(false);setCode('');setPassword('');setConfirm('');}
    }}>
      <p className="study-help">手机号用于定位账号，恢复码用于验证身份。无需短信；重置不会删除修炼记录。</p>
      <label>手机号或用户名<input aria-label="找回账号" autoComplete="username" value={identifier} onChange={e=>setIdentifier(e.target.value)} required /></label>
      <label>恢复码<input aria-label="账号恢复码" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} onChange={e=>setCode(e.target.value)} required /></label>
      <label>新密码<input aria-label="找回新密码" type="password" autoComplete="new-password" minLength={8} maxLength={128} value={password} onChange={e=>setPassword(e.target.value)} required /></label>
      <label>确认新密码<input aria-label="找回确认密码" type="password" autoComplete="new-password" minLength={8} value={confirm} onChange={e=>setConfirm(e.target.value)} required /></label>
      {error && <p role="alert">{error}</p>}
      <button className="btn btn--primary" disabled={control.busy}>重置密码并保留进度</button>
    </form>}
  </div>;
}
