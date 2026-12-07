import {CLASSIC_PALETTES} from "./classicPalettes.ts";
/** The original eleven color choices now share one Liquid Glass material. */
export const APPEARANCE_OPTIONS = [
  {id: 'green', label: 'Green', note: 'Default', accent: '#006b61', background: '#55c9c2'},
  {id: 'blue', label: 'Blue', accent: '#286b97'},
  {id: 'indigo', label: 'Indigo', accent: '#5260a0'},
  {id: 'purple', label: 'Purple', accent: '#79509c'},
  {id: 'rose', label: 'Rose', accent: '#a04770'},
  {id: 'coral', label: 'Coral', accent: '#ae4f43'},
  {id: 'amber', label: 'Amber', accent: '#916315'},
  {id: 'olive', label: 'Olive', accent: '#626f32'},
  {id: 'slate', label: 'Slate', accent: '#506975'},
  {id: 'white', label: 'White', note: 'Light mode', accent: '#424c56', background: '#f5f6f7'},
  {id: 'black', label: 'Black', note: 'Dark mode', accent: '#c7d1d9', background: '#111315'},
] as const;

type LiquidColor = typeof APPEARANCE_OPTIONS[number]['id'];
export type AppearanceColor = LiquidColor | `classic-${LiquidColor}`;
/** Retired glass IDs and invalid values resolve to the default Green Liquid Glass. */
export function appearanceColor(value: unknown): AppearanceColor {
  return APPEARANCE_PALETTES.some(p => p.id === value) ? value as AppearanceColor : 'green';
}

function mix(a: string, b: string, weight: number) {
  return '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * weight + parseInt(b.slice(i, i + 2), 16) * (1 - weight)).toString(16).padStart(2, '0')).join('');
}


/** A luminous backdrop needs its own saturation, independent of readable button ink. */
function glassTint(hex: string) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r!, g!, b!), min = Math.min(r!, g!, b!), delta = max - min;
  const hue = delta === 0 ? 0 : (max === r ? (g! - b!) / delta + (g! < b! ? 6 : 0) : max === g ? (b! - r!) / delta + 2 : (r! - g!) / delta + 4) / 6;
  const saturation = .6, lightness = .56, a = saturation * Math.min(lightness, 1 - lightness);
  return '#' + [0, 8, 4].map(n => {
    const k = (n + hue * 12) % 12;
    return Math.round(255 * (lightness - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  }).join('');
}

const LIQUID_PALETTES = APPEARANCE_OPTIONS.map(option => {
  const dark = option.id === 'black', neutral = dark || option.id === 'white', accent = option.accent;
  const background = 'background' in option ? option.background : glassTint(accent);
  const glow = neutral ? background : option.id === 'green' ? '#27bcb6' : glassTint(accent);
  const surface = dark ? '#1c1f23' : mix(accent, '#ffffff', .025);
  const soft = dark ? '#282d33' : mix(accent, '#ffffff', .075);
  const tint = dark ? '#343c44' : mix(accent, '#ffffff', .13);
  const text = dark ? '#f1f4f7' : '#0b1c20';
  const muted = dark ? '#c6cdd6' : '#20353b';
  const border = dark ? '#48515a' : mix(accent, '#ffffff', .24);
  const onAccent = dark ? '#14191d' : '#ffffff';
  const highlight = dark ? '#c3cddc' : '#ffffff';
  const shade = dark ? '#000000' : neutral ? '#303b48' : mix(accent, '#071c1a', .65);
  const rim = dark ? '#657083' : neutral ? '#adb7c2' : mix(accent, '#ffffff', .44);
  const variables: Record<string, string> = {
    '--bg': background, '--surface': surface, '--surface-2': soft, '--text': text, '--muted': muted,
    '--border': border + 'a6', '--accent': accent, '--accent-text': onAccent, '--accent-soft': tint,
    '--glass': surface + (dark ? 'bf' : '80'), '--glass-strong': surface + (dark ? 'ed' : 'e8'),
    '--radius': '26px', '--brand': accent, '--line': border,
    '--shadow': '0 8px 28px ' + shade + '25, inset 0 1px 0 ' + highlight + '66',
    '--palette-surface': surface, '--palette-soft': soft, '--palette-tint': tint,
    '--palette-ink': text, '--palette-muted': muted, '--palette-accent': accent,
    '--palette-accent-strong': mix(accent, dark ? '#ffffff' : '#000000', .9),
    '--palette-accent-start': mix(accent, '#ffffff', .975), '--palette-accent-end': mix(accent, '#000000', .9),
    '--palette-on-accent': onAccent, '--palette-border': border, '--palette-glass-border': highlight,
    '--palette-shadow': shade, '--palette-glow': dark ? '#20262c' : mix(accent, '#ffffff', .16),
    '--appearance-arrow': 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'16\' height=\'16\' viewBox=\'0 0 24 24\'%3E%3Cpath d=\'m6 9 6 6 6-6\' fill=\'none\' stroke=\'%23' + accent.slice(1) + '\' stroke-width=\'2\' stroke-linecap=\'round\' stroke-linejoin=\'round\'/%3E%3C/svg%3E")',
    '--glass-panel-start': (neutral ? surface : mix(glow, '#dfe9f5', .12)) + (dark ? 'b8' : 'a1'),
    '--glass-panel-mid': (neutral ? surface : mix(glow, '#c8dbed', .12)) + (dark ? '9e' : '8a'),
    '--glass-panel-end': (neutral ? surface : mix(glow, '#dcf1f7', .14)) + (dark ? 'b8' : '94'),
    '--glass-link': dark ? accent : mix(accent, '#000000', .45),
    '--glass-highlight': highlight, '--glass-shade': shade, '--glass-rim-low': rim,
    '--glass-panel-border': highlight + (dark ? '80' : 'e6'),
    '--glass-control': surface + (dark ? 'c7' : '66'),
    '--glass-chat-bubble': surface + (dark ? 'f5' : 'f0'),
    '--glass-far-start': dark ? '#272d37' : neutral ? '#f6f7fa' : mix(glow, '#ffffff', .42),
    '--glass-far-middle': dark ? '#3a4350' : neutral ? '#d5dae2' : glow,
    '--glass-far-end': dark ? '#11161f' : neutral ? '#adb8c7' : mix(glow, accent, .72),
    '--glass-wave-light': dark ? '#8491a5' : neutral ? '#ffffff' : mix(glow, '#ffffff', .28),
    '--glass-iridescence': dark ? '#717f94' : neutral ? '#e4e6f0' : mix(glow, '#e7c9ff', .2),
    '--glass-wave-shade': dark ? '#000000' : neutral ? '#4f5f73' : mix(accent, '#123c48', .68),
    ...(dark ? {
      '--privacy': '#a7c6ee', '--danger': '#ffa5b5', '--success': '#8bdcb1',
      '--warning-bg': '#342c1d', '--warning-text': '#f1d296', '--info-bg': '#22303e', '--info-text': '#bbd8ef',
      '--error-bg': '#39252c', '--error-text': '#ffb5c3', '--success-bg': '#20352c', '--success-text': '#a6e6c2',
    } : {}),
  };
  return {...option, background, glass: 'liquid' as const, mode: dark ? 'dark' as const : 'light' as const, variables};
});

export const APPEARANCE_PALETTES = [...LIQUID_PALETTES, ...CLASSIC_PALETTES.map(p => ({...p, glass: undefined, variables: {...p.variables} as Record<string,string>}))];

export const APPEARANCE_VARIABLES = [...new Set(APPEARANCE_PALETTES.flatMap(p => Object.keys(p.variables)))];
