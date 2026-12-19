import './styles/tokens.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/topbar.css';
import './styles/sidebar.css';
import './styles/clawd.css';
import './styles/meta.css';
import './styles/list.css';
import './styles/cards.css';
import './styles/tags.css';
import './styles/board.css';
import './styles/calendar.css';
import './styles/score.css';
import './styles/score-calendar.css';
import './styles/capture-bar.css';
import './styles/detail.css';
import './styles/notes.css';
import './styles/overlays.css';
import './styles/palette.css';
import './styles/settings.css';
import './styles/widget.css';
import { on } from './api';
import { t } from './lib/i18n';
import { App } from './ui/app';
import { showError } from './ui/errors';

function boot(): void {
  const root = document.getElementById('app');
  if (!root) throw new Error('#app root element missing');
  const app = new App(root);
  app.start().catch((error) => showError(t('errLoad'), error));
  on('open-settings', () => app.openSettings()).catch((error) => showError(t('errAction'), error));
}

boot();
