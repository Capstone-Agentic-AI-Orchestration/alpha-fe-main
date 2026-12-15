import { DEFAULT_THEME_ID } from '../model/registry';
import goldNavigation from '../model/gold-navigation.json';
import { useTheme } from './ThemeProvider';

export function useAppearanceViewModel() {
  const {themeId,themes,setTheme,resetTheme,persistenceError}=useTheme();
  return {
    options:themes.map(theme=>{
      const gold = theme.id === 'gold';
      return {id:theme.id,name:theme.name,description:theme.description,modeLabel:theme.mode==='light'?'Light':'Dark',isDefault:theme.id===DEFAULT_THEME_ID,selected:theme.id===themeId,
      colors: gold ? [theme.colors.surface, goldNavigation.colors.shell, theme.colors.action]
        : [theme.colors.canvas, theme.colors.surface, theme.colors.accent, theme.colors.secondary],
      preview:{backgroundColor:theme.colors.canvas,color:theme.colors.textPrimary,borderColor:theme.colors.divider},
      panelColor:theme.colors.surface,accent:gold ? theme.colors.action : theme.colors.accent,secondary:theme.colors.secondary,textColor:theme.colors.textSecondary};
    }),
    selectTheme:setTheme,resetTheme,persistenceError,
  };
}
export type AppearancePresentation = ReturnType<typeof useAppearanceViewModel>;
