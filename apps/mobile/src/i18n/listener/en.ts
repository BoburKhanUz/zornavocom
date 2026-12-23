import type { DeepStrings } from '../locales/types';
import type { ListenerTranslation } from './uz-Latn';

const en: DeepStrings<ListenerTranslation> = {
  update: {
    softTitle: 'A new version is out',
    softBody: 'ZoʻrNavo {{version}} brings new features and fixes.',
    softBodyNoVersion: 'A new version of ZoʻrNavo with new features and fixes.',
    action: 'Update',
    later: 'Later',
    forceTitle: 'Please update the app',
    forceBody: 'This version is no longer supported. Update ZoʻrNavo to keep listening.',
    forceStoreIos: 'Update on the App Store',
    forceStoreAndroid: 'Update on Google Play',
    currentVersion: 'Current version: {{version}}',
    openFailed: 'Could not open the store. Please update the app manually.',
  },
  maintenance: {
    title: 'Maintenance',
    fallback: 'Maintenance is in progress — some features may be temporarily unavailable.',
  },
  skip: {
    limitReached: 'You have reached the skip limit. Try again in {{minutes}} min.',
    limitReachedSoon: 'You have reached the skip limit. Try again shortly.',
    premium: 'Premium',
  },
  browse: {
    charts: 'Charts',
    chartsHint: 'The most played',
    moods: 'Moods',
    moodsHint: 'Music for every mood',
    allGenres: 'All genres',
  },
  charts: {
    title: 'Charts',
    daily: 'Daily',
    weekly: 'Weekly',
    monthly: 'Monthly',
    updated: 'Updated: {{date}}',
    empty: 'The chart is not ready yet',
    emptyHint: 'The chart will appear here once enough plays are in.',
    new: 'New',
    up: 'Up {{count}}',
    down: 'Down {{count}}',
    same: 'No change',
    unavailable: 'Charts are not available right now',
  },
  genre: {
    title: 'Genres',
    overline: 'Genre',
    topTracks: 'Top tracks',
    albums: 'Albums',
    artists: 'Artists',
    playlists: 'Playlists',
    empty: 'No music in this genre yet',
  },
  mood: {
    title: 'Moods',
    overline: 'Mood',
    tracks: 'Tracks',
    playlists: 'Playlists',
    empty: 'No music for this mood yet',
    unavailable: 'Moods are not available right now',
  },
  follows: {
    title: 'Following',
    subtitle_one: '{{count}} artist',
    subtitle_other: '{{count}} artists',
    empty: 'You are not following anyone yet',
    emptyHint: 'Tap “Follow” on an artist page and we will tell you about new releases.',
  },
  history: {
    clearFailed: 'Could not clear history. Check your connection.',
  },
};

export default en;
