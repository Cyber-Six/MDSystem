import React, { useState } from 'react';

const palettes = {
  background: ['#FFE29B', '#9DE1D4', '#ADCFFF', '#CFBEFD', '#FFBBAD', '#D6E5ED', '#F6BDDC', '#C4E7A7'],
  skin: ['#FFE2C4', '#F8C99B', '#EBA975', '#CE8656', '#AD6946', '#87492F', '#683823', '#48281F'],
  hairColor: ['#292332', '#513027', '#885034', '#B05235', '#E4B651', '#A9ACBA', '#524488', '#185467'],
  shirt: ['#35558A', '#05847D', '#9951B9', '#E25261', '#D99010', '#4E7838', '#384054', '#EE8352'],
};
palettes.hatColor = palettes.shirt;
palettes.frameColor = ['#252238', '#F3C557', '#AD3847', '#3566AB', '#007865', '#FFFFFF', '#8458BD', '#CD6744'];
const options = {
  hair: ['Side part', 'Fringe', 'Curls', 'Bob', 'Bun', 'Buzz cut', 'Long', 'Shaved'],
  eyes: ['Open', 'Wink', 'Joyful', 'Relaxed'],
  mouth: ['Smile', 'Grin', 'Calm', 'Surprised'],
  glasses: ['None', 'Round', 'Square', 'Sunglasses', 'Cat eye', 'Aviator'],
  accessory: ['None', 'Freckles', 'Blush', 'Earrings', 'Moustache', 'Beard'],
  outfit: ['Crew neck', 'Collar', 'Hoodie', 'Striped tee', 'Denim jacket', 'Overalls', 'Varsity', 'V-neck'],
  hat: ['None', 'Baseball cap', 'Beanie', 'Bucket hat', 'Visor', 'Beret'],
  gear: ['None', 'Headphones', 'Hoops', 'Star studs', 'Necklace'],
};
const labels = {
  hat: 'Headwear', hatColor: 'Hat color', frameColor: 'Frame color', gear: 'Accessories', background: 'Background', skin: 'Skin tone', hairColor: 'Hair color', shirt: 'Clothing color',
  hair: 'Hair style', eyes: 'Eyes', mouth: 'Mouth', glasses: 'Eyewear', accessory: 'Details', outfit: 'Outfit',
};
const groups = { Face: ['skin', 'eyes', 'mouth'], Head: ['hair', 'hairColor', 'hat', 'hatColor'], Extras: ['glasses', 'frameColor', 'accessory', 'gear'], Style: ['outfit', 'shirt', 'background'] };

function randomAvatar() {
  return normalizeAvatar({ seed: Math.floor(Math.random() * 0x100000000) });
}

export function normalizeAvatar(value, accountKey = '') {
  // A stable fallback covers older accounts, including obsolete photo preferences.
  let seed = 2166136261;
  for (const char of accountKey) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  if (Number.isInteger(value?.seed)) seed = value.seed;
  const avatar = {};
  for (const [key, choices] of Object.entries({ ...options, ...palettes })) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const index = value?.[key];
    const legacy = value && value.seed == null && value.hair != null && index == null;
    avatar[key] = legacy && ['hat', 'gear', 'frameColor'].includes(key) ? 0 : Number.isInteger(index) && index >= 0 && index < choices.length
      ? index : Math.floor(seed / 0x100000000 * choices.length);
  }
  return avatar;
}

export function ProfileAvatar({ avatar, size = 32 }) {
  const look = normalizeAvatar(avatar);
  const { hair, eyes, mouth, glasses, accessory, outfit } = look;
  const skin = palettes.skin[look.skin];
  const ink = palettes.hairColor[look.hairColor];
  const shirt = palettes.shirt[look.shirt];
  const cap = palettes.hatColor[look.hatColor];
  const frame = palettes.frameColor[look.frameColor];
  const { hat, gear } = look;
  const frames = glasses === 1 ? 8 : 3;
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className="shrink-0 rounded-full" aria-hidden="true">
      <rect width="100" height="100" fill={palettes.background[look.background]} />
      {hair === 4 && (!hat || hat === 4) && <circle cx="50" cy="15" r="15" fill={ink} />}
      {(hair === 3 || hair === 6) && <rect x="16" y="14" width="68" height={hair === 6 ? 83 : 57} rx="25" fill={ink} />}
      <path d="M9 104Q11 79 40 76H60Q89 79 91 104Z" fill={shirt} />
      <path d="M40 69V79Q50 91 60 79V69" fill={skin} />
      {outfit === 1 && <path d="M40 75L50 84L39 91L31 78ZM60 75L50 84L61 91L69 78Z" fill="#fff" />}
      {outfit === 2 && <g fill="none" stroke="#fff" strokeWidth="3"><path d="M26 81Q50 98 74 81M42 88V99M58 88V99" opacity=".8" /></g>}
      {outfit === 3 && <path d="M22 85H78M15 94H85" stroke="white" strokeWidth="4" />}
      {outfit === 4 && <g><path d="M16 100L22 83L38 76L44 100M84 100L78 83L62 76L56 100" fill="#345887" /><path d="M30 79L41 91M70 79L59 91" stroke="#BADBFF" strokeWidth="3" /></g>}
      {outfit === 5 && <path d="M28 79H36V88H64V79H72V100H28Z" fill="#263D65" />}
      {outfit === 6 && <path d="M29 80L22 100H8Q10 86 29 80M71 80L78 100H92Q90 86 71 80" fill="white" />}
      {outfit === 7 && <path d="M36 77L50 93L64 77" stroke="white" strokeWidth="4" fill="none" />}
      {gear === 4 && <path d="M33 77Q50 106 67 77M50 91V97" stroke="#FFDB70" strokeWidth="3" fill="none" />}
      <g fill={skin}>
        <circle cx="22" cy="51" r="8" /><circle cx="78" cy="51" r="8" />
        <rect x="21" y="13" width="58" height="64" rx="28" />
      </g>
      <g fill={ink}>
        {hair === 0 && <path d="M19 49Q9 8 52 9Q83 7 81 48Q72 43 66 26Q53 41 27 38L22 50Z" />}
        {hair === 1 && <path d="M19 49Q11 7 50 9Q88 8 81 49L73 34H53L50 26L48 34H27Z" />}
        {hair === 2 && [[23,31],[29,21],[40,16],[52,16],[64,18],[74,24],[78,34],[43,24],[58,25]].map(([x,y]) => <circle key={x} cx={x} cy={y} r="10" />)}
        {[3,4,6].includes(hair) && <path d="M19 53Q10 10 50 10T81 53L75 41Q58 35 51 24Q42 36 25 40Z" />}
        {hair === 5 && <path d="M21 40Q18 10 50 10T79 40L69 27Q50 24 31 27Z" />}
        {hair === 6 && <path d="M21 39Q29 66 18 86L26 83Q34 67 27 36M79 39Q71 66 82 86L74 83Q66 67 73 36" />}
        {accessory === 5 && <path d="M22 51Q28 61 36 63Q50 59 64 63Q73 60 78 51Q76 79 50 79Q25 79 22 51" />}
      </g>
      <g fill={cap}>
        {hat === 1 && <><path d="M16 34Q16 4 50 4T84 34Z" /><path d="M16 32Q58 19 94 36L94 40L16 36Z" /><path d="M16 34Q58 21 94 38" stroke="#0004" strokeWidth="4" fill="none"/><circle cx="50" cy="17" r="6" fill="white" /></>}
        {hat === 2 && <><path d="M15 32Q15 6 50 6T85 32Z" /><circle cx="50" cy="7" r="7" /><rect x="13" y="24" width="74" height="12" rx="5" stroke="#0003" strokeWidth="2"/></>}
        {hat === 3 && <><path d="M8 36L19 23L25 8Q50 3 75 8L81 23L92 36Z" /><path d="M19 23H81" stroke="#fff9" strokeWidth="5"/></>}
        {hat === 4 && <path d="M15 25H85L95 36H15Z" />}
        {hat === 5 && <path d="M17 33Q-2 15 34 6Q89 -3 83 24L77 31Z" />}
      </g>
      {gear === 1 && <g stroke="#292332" strokeWidth="5" fill={shirt}><path d="M14 52C5 -8 95 -8 86 52" fill="none"/><rect x="9" y="40" width="13" height="23" rx="6"/><rect x="78" y="40" width="13" height="23" rx="6"/></g>}
      {[37,63].map(x => (
        <g key={x} transform={'translate(' + x + ' 48)'} strokeLinecap="round">
          <path d="M-5 -7Q0 -10 5 -7" fill="none" stroke={ink} strokeWidth="2.4" />
          {eyes === 2 || (eyes === 1 && x === 63) || eyes === 3
            ? <path d={eyes === 3 ? 'M-4 0Q0 4 4 0' : 'M-4 1Q0 -5 4 1'} stroke="#241F2A" fill="none" strokeWidth="3" />
            : <><ellipse rx="3.4" ry="4.5" fill="#241F2A" /><circle cx="1" cy="-1.5" r="1" fill="white" /></>}
          {accessory === 1 && <g fill="#703A29" opacity=".65"><circle cx="-4" cy="8" r="1.4" /><circle cy="10" r="1.4" /><circle cx="4" cy="8" r="1.4" /></g>}
          {accessory === 2 && <ellipse cy="10" rx="7" ry="3.5" fill="#E96772" opacity=".55" />}
          {accessory === 3 && <circle cx={x === 37 ? -17 : 17} cy="10" r="3" fill="#FFD657" stroke="#AC7227" />}
          {gear === 2 && <circle cx={x === 37 ? -18 : 18} cy="15" r="5" stroke="#FFDA54" strokeWidth="2.5" fill="none" />}
          {gear === 3 && <path transform={'translate(' + (x === 37 ? -18 : 18) + ' 12)'} d="M0 -6L2 -2L6 -2L3 1L4 5L0 3L-4 5L-3 1L-6 -2L-2 -2Z" fill="#FFDD56" />}
          {glasses >= 4 && <path transform={x === 63 ? 'scale(-1 1)' : undefined} d={glasses === 4 ? 'M-13 -10L10 -6Q11 10 0 8Q-10 8 -13 -10Z' : 'M-10 -7H7Q16 7 -3 10Q-12 10 -10 -7Z'} stroke={frame} strokeWidth="2.5" fill={glasses === 5 ? '#252238cc' : '#ffffff20'} />}
          {glasses > 0 && glasses < 4 && <rect x="-10" y="-8" width="20" height="16" rx={frames} fill={glasses === 3 ? '#272337' : '#ffffff20'} stroke={frame} strokeWidth="2.5" />}
        </g>
      ))}
      {glasses > 0 && <path d="M47 47H53M27 47L21 45M73 47L79 45" stroke={frame} strokeWidth="2.5" />}
      <path d="M49 51L47 56H51" stroke="#7C372C" opacity=".42" strokeWidth="2" fill="none" strokeLinecap="round" />
      <g stroke="#502533" strokeWidth="2.5" strokeLinecap="round" fill="none">
        {mouth === 0 && <path d="M43 62Q50 70 57 62" />}
        {mouth === 1 && <path d="M41 62H59Q50 77 41 62Z" fill="#fff" />}
        {mouth === 2 && <path d="M46 64H54" />}
        {mouth === 3 && <circle cx="50" cy="64" r="3.5" fill="#502533" />}
      </g>
      {accessory === 4 && <path d="M50 59Q45 55 36 62Q45 64 50 61Q55 64 64 62Q55 55 50 59" fill={ink} />}
    </svg>
  );
}

export function ProfileEditor({ settings, saveProfile }) {
  const [draft, setDraft] = useState(null);
  const [group, setGroup] = useState('Face');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const avatar = draft || normalizeAvatar(settings.avatar);
  const button = 'rounded-md border border-neutral-300 px-2.5 py-2 text-xs font-medium dark:border-neutral-600';
  function change(key, value) {
    setDraft(previous => ({ ...previous, [key]: value }));
  }

  async function save() {
    setBusy(true);
    try {
      await saveProfile({ avatar });
      setDraft(null);
    } catch {
      setError('Could not save your avatar. Please retry.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-3 flex w-full flex-col items-center gap-3 text-neutral-800 dark:text-neutral-100">
      <ProfileAvatar avatar={avatar} size={draft ? 136 : 76} />
      {!draft ? <button type="button" className={button} onClick={() => {
        setError('');
        setDraft(avatar);
      }}>Edit avatar</button> : (
        <fieldset disabled={busy} className="w-full min-w-0 space-y-3 text-left text-xs">
          <div className="flex justify-center gap-2">
            <button type="button" className={button} onClick={() => setDraft(randomAvatar())}>Randomize</button>
            <button type="button" className={button} onClick={() => setDraft(normalizeAvatar(settings.avatar))}>Reset avatar</button>
          </div>
          <div className="flex rounded-lg bg-neutral-100 p-1 dark:bg-neutral-900">
            {Object.keys(groups).map(tab => <button key={tab} type="button" aria-pressed={group === tab}
              className="flex-1 rounded-md py-2 font-semibold aria-pressed:bg-primary-500 aria-pressed:text-neutral-900"
              onClick={() => setGroup(tab)}>{tab}</button>)}
          </div>
          {groups[group].map(key => (
            <div key={key} className="space-y-1.5">
              {palettes[key] ? (
                <fieldset>
                  <legend className="mb-1.5 font-medium">{labels[key]}</legend>
                  <div className="flex flex-wrap justify-between gap-1">
                    {palettes[key].map((color, index) => (
                      <button type="button" key={color} title={labels[key] + ' ' + (index + 1)}
                        aria-label={labels[key] + ' ' + (index + 1)} aria-pressed={avatar[key] === index}
                        style={{ backgroundColor: color }} onClick={() => change(key, index)}
                        className="h-7 w-7 rounded-full border border-black/10 aria-pressed:ring-2 aria-pressed:ring-primary-500 aria-pressed:ring-offset-2 dark:ring-offset-neutral-800" />
                    ))}
                  </div>
                </fieldset>
              ) : (
                <label className="flex items-center justify-between gap-2 font-medium">{labels[key]}
                  <select className="w-3/5 rounded-md border border-neutral-300 bg-white p-2 text-xs dark:border-neutral-600 dark:bg-neutral-800"
                    value={avatar[key]} onChange={event => change(key, Number(event.target.value))}>
                    {options[key].map((label, index) => <option key={label} value={index}>{label}</option>)}
                  </select>
                </label>
              )}
            </div>
          ))}
          {error && <p role="alert" className="text-red-600 dark:text-red-300">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className={button} onClick={() => setDraft(null)}>Cancel</button>
            <button type="button" className="rounded-md bg-primary-500 px-3 py-2 font-semibold text-neutral-900" onClick={save}>{busy ? 'Saving…' : 'Save avatar'}</button>
          </div>
        </fieldset>
      )}
    </div>
  );
}
