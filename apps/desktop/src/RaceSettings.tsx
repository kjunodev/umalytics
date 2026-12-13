import { strategy, type StaminaInput } from './staminaTypes';

const toggles = [['assume_skills_activate', 'Assume skills activate'], ['rushed', 'Rushed'], ['spot_struggle', 'Spot Struggle'], ['dueling', 'Dueling'], ['lane_movement', 'Lane movement']] as const;
export function RaceSettings({ input, onChange, onMood }: { input: StaminaInput; onChange: (patch: Partial<StaminaInput>) => void; onMood: (mood: number) => void }) {
  const runaway = strategy(input.build) === 5;
  const rival = runaway && input.spot_struggle && input.runaway_rival;
  return <>
    <div className="field"><span>Target</span><div className="seg" role="group" aria-label="Target">{([90, 95, 99] as const).map(target => <button type="button" key={target} aria-pressed={input.target === target} onClick={() => onChange({ target })}>{target}%</button>)}</div><small className="muted">Higher targets use more samples and take longer.</small></div>
    <div className="field"><span>Field</span><div className="seg field-options" role="group" aria-label="Field">{(['average_lobby', 'mirror', 'pacemaker'] as const).map(field => <button type="button" key={field} aria-pressed={input.field === field} onClick={() => onChange({ field })}>{field === 'average_lobby' ? 'Average lobby' : field === 'mirror' ? 'Mirror' : '2-runner (skill position conditions see 2 runners)'}</button>)}</div><small className="muted">{rival ? (input.field === 'pacemaker' ? 'One Runaway pacemaker.' : 'One of the two Front runners is a Runaway. Other opponents have no skills.') : input.field === 'mirror' ? '8 opponents with your submitted stats · A aptitudes · Great · no skills · 2 Front / 3 Pace / 2 Late / 1 End.' : input.field === 'average_lobby' ? '8 opponents · 1500/1200/1200/800/1200 · A aptitudes · Great · no skills.' : 'One Front runner; position conditions see 2 runners.'}</small></div>
    {toggles.map(([key, label]) => <label className="toggle-row" key={key} title={key === 'spot_struggle' ? 'Front runners only. Triggers when 2+ Fronts contest the lead early in the race. Runaways contest only other Runaways.' : key === 'dueling' ? 'Final straight, when two runners run side by side.' : undefined}><span>{label}</span><input type="checkbox" checked={input[key]} onChange={event => onChange({ [key]: event.target.checked })}/></label>)}
    {runaway && <>
      <label className="toggle-row"><span>Runaway rival</span><input type="checkbox" checked={!!rival} disabled={!input.spot_struggle} onChange={event => onChange({ runaway_rival: event.target.checked })}/></label>
      <small className="muted">{input.spot_struggle ? 'Give one Front opponent Runaway. Spot Struggle can occur if the two contest the lead early.' : 'Turn on Spot Struggle to add a Runaway rival.'}</small>
    </>}
    <small className="muted">Assume skills activate passes Wit checks. Timing and position conditions still apply.</small>
    <label>Mood<select aria-label="Mood" value={input.build.motivation} onChange={event => onMood(Number(event.target.value))}>{['Awful', 'Bad', 'Normal', 'Good', 'Great'].map((name, index) => <option key={name} value={index + 1}>{name}</option>)}</select></label>
  </>;
}
