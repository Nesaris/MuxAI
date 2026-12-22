// Before the first paint: the theme and the place of the menu this person chose.
try {
  const root = document.documentElement, theme = localStorage.getItem('theme'), place = localStorage.getItem('socle.disposition');
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  if (/^(gauche|haut|bas|droite)$/.test(place)) root.dataset.disposition = place;
} catch { /* storage unavailable: the defaults of the page */ }
