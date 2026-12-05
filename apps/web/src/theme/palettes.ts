/** The original eleven color choices now share one Liquid Glass material. */
export const APPEARANCE_OPTIONS = [
  {id: 'green', label: 'Green', note: 'Default', accent: '#087c6c', background: '#c8e8e1'},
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

export type AppearanceColor = typeof APPEARANCE_OPTIONS[number]['id'];
/** Retired glass IDs and invalid values resolve to the default Green Liquid Glass. */
export function appearanceColor(value: unknown): AppearanceColor {
  return APPEARANCE_OPTIONS.some(p => p.id === value) ? value as AppearanceColor : 'green';
}

function mix(a: string, b: string, weight: number) {
  return '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * weight + parseInt(b.slice(i, i + 2), 16) * (1 - weight)).toString(16).padStart(2, '0')).join('');
}

export const APPEARANCE_PALETTES = APPEARANCE_OPTIONS.map(option => {
  const dark = option.id === 'black', neutral = dark || option.id === 'white', accent = option.accent;
  const background = 'background' in option ? option.background : mix(accent, '#ffffff', .2);
  const surface = dark ? '#1c1f23' : mix(accent, '#ffffff', .025);
  const soft = dark ? '#282d33' : mix(accent, '#ffffff', .075);
  const tint = dark ? '#343c44' : mix(accent, '#ffffff', .13);
  const text = dark ? '#eef1f4' : mix(accent, '#172024', .12);
  const muted = dark ? '#acb6c1' : mix(accent, '#47555b', .12);
  const border = dark ? '#48515a' : mix(accent, '#ffffff', .24);
  const onAccent = dark ? '#14191d' : '#ffffff';
  const highlight = dark ? '#c3cddc' : '#ffffff';
  const shade = dark ? '#000000' : neutral ? '#303b48' : mix(accent, '#071c1a', .65);
  const rim = dark ? '#657083' : neutral ? '#adb7c2' : mix(accent, '#ffffff', .44);
  const variables: Record<string, string> = {
    '--bg': background, '--surface': surface, '--surface-2': soft, '--text': text, '--muted': muted,
    '--border': border + 'a6', '--accent': accent, '--accent-text': onAccent, '--accent-soft': tint,
    '--glass': surface + (dark ? 'd9' : 'a6'), '--glass-strong': surface + (dark ? 'ed' : 'c7'),
    '--radius': '18px', '--brand': accent, '--line': border,
    '--shadow': '0 8px 28px ' + shade + '25, inset 0 1px 0 ' + highlight + '66',
    '--palette-surface': surface, '--palette-soft': soft, '--palette-tint': tint,
    '--palette-ink': text, '--palette-muted': muted, '--palette-accent': accent,
    '--palette-accent-strong': mix(accent, dark ? '#ffffff' : '#000000', .9),
    '--palette-accent-start': mix(accent, '#ffffff', .975), '--palette-accent-end': mix(accent, '#000000', .9),
    '--palette-on-accent': onAccent, '--palette-border': border, '--palette-glass-border': highlight,
    '--palette-shadow': shade, '--palette-glow': dark ? '#20262c' : mix(accent, '#ffffff', .16),
    '--appearance-arrow': 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'16\' height=\'16\' viewBox=\'0 0 24 24\'%3E%3Cpath d=\'m6 9 6 6 6-6\' fill=\'none\' stroke=\'%23' + accent.slice(1) + '\' stroke-width=\'2\' stroke-linecap=\'round\' stroke-linejoin=\'round\'/%3E%3C/svg%3E")',
    '--glass-panel-start': surface + (dark ? 'ed' : 'c7'),
    '--glass-panel-mid': surface + (dark ? 'e0' : 'bd'),
    '--glass-panel-end': mix(surface, dark ? '#0c1016' : accent, .94) + (dark ? 'e0' : 'bd'),
    '--glass-highlight': highlight, '--glass-shade': shade, '--glass-rim-low': rim,
    '--glass-panel-border': highlight + (dark ? '52' : 'cc'),
    '--glass-control': surface + (dark ? 'ed' : 'd9'),
    '--glass-chat-bubble': surface + (dark ? 'f5' : 'f0'),
    '--glass-far-start': dark ? '#1c232d' : mix(accent, '#ffffff', .07),
    '--glass-far-middle': dark ? '#252e3b' : mix(accent, '#ffffff', .28),
    '--glass-far-end': dark ? '#0c1016' : mix(accent, '#ffffff', .4),
    '--glass-wave-light': dark ? '#536074' : mix(accent, '#ffffff', .08),
    '--glass-wave-shade': dark ? '#000000' : mix(accent, '#000000', .72),
    ...(dark ? {
      '--privacy': '#a7c6ee', '--danger': '#ffa5b5', '--success': '#8bdcb1',
      '--warning-bg': '#342c1d', '--warning-text': '#f1d296', '--info-bg': '#22303e', '--info-text': '#bbd8ef',
      '--error-bg': '#39252c', '--error-text': '#ffb5c3', '--success-bg': '#20352c', '--success-text': '#a6e6c2',
    } : {}),
  };
  return {...option, background, glass: 'liquid' as const, mode: dark ? 'dark' as const : 'light' as const, variables};
});

export const APPEARANCE_VARIABLES = [...new Set(APPEARANCE_PALETTES.flatMap(p => Object.keys(p.variables)))];
