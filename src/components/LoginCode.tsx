import { useState } from 'react';
import { api, haptic, setSessionToken } from '../api';
import { BusyButton } from './ui';

const BOT_URL = 'https://t.me/BuildMateMVP_Bot';

export default function LoginCode({ done }: { done: () => void }) {
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const submit = async () => {
    setMsg('');
    try {
      const res = await api<{ token: string }>('/api/auth/code', { method: 'POST', body: JSON.stringify({ code: code.trim() }) });
      setSessionToken(res.token);
      haptic('success');
      done();
    } catch (e: any) { haptic('error'); setMsg(e.message); }
  };
  return (
    <div className="card">
      <h2>Вход в BuildMate</h2>
      <p>Откройте в Телеграме бота <a href={BOT_URL} target="_blank" rel="noopener noreferrer">BuildMate</a>, отправьте <b>/login</b> и введите 6 цифр из ответа бота.</p>
      <div className="row">
        <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" enterKeyHint="done" aria-label="Код входа из бота" placeholder="Код из бота" onKeyDown={(e) => { if (e.key === 'Enter' && code.trim()) submit(); }} />
        <BusyButton className="btn primary" onClick={submit}>Войти</BusyButton>
      </div>
      {msg && <div className="field-error">{msg}</div>}
    </div>
  );
}
