import { useId } from 'react';
import { useTheme, type ThemeId } from '@/shared/theme';

export function PreviewAppearanceSelect() {
  const { themeId, themes, setTheme, persistenceError } = useTheme();
  const id = useId();
  return <div className="inline-flex items-center gap-2 text-xs text-content-secondary">
    <label htmlFor={id}>Appearance</label>
    <select id={id} value={themeId} onChange={event => void setTheme(event.target.value as ThemeId)}
      className="rounded-md border border-control bg-surface px-2 py-1 text-content focus-visible:ring-2 focus-visible:ring-focus">
      {themes.map(theme => <option key={theme.id} value={theme.id}>{theme.name}</option>)}
    </select>
    {persistenceError && <span role="alert" className="text-status-danger">{persistenceError}</span>}
  </div>;
}
