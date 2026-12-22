// ========================================
// SADO Music Platform - Complete Application
// ========================================

// ===== STATE =====
let currentPage = 'home';
let currentTrack = null;
let isPlaying = false;
let progress = 0;
let volume = 80;
let isShuffle = false;
let isRepeat = false;
let isMuted = false;
let queue = [];
let searchQuery = '';
let contextTrack = null;
let authMode = 'login';
let currentEqPreset = 1;
let currentAudioQuality = 'hq';
let showLyrics = false;

// ===== DOM =====
const mainContent = document.getElementById('mainContent');
const header = document.getElementById('header');

// ===== INIT =====
document.addEventListener('DOMContentLoaded', () => {
    currentTrack = ALL_TRACKS[0];
    queue = [...ALL_TRACKS];
    navigateTo('home');
    updatePlayerUI();
    renderSidebarPlaylists();
    setupEventListeners();
    loadUserState();
});

// ===== SCROLL =====
mainContent?.addEventListener('scroll', () => {
    header?.classList.toggle('scrolled', mainContent.scrollTop > 20);
});

// ===== NAVIGATION =====
function navigateTo(page, params = {}) {
    currentPage = page;
    document.querySelectorAll('.sidebar__item, .mobile-nav__item').forEach(item => {
        item.classList.toggle('active', item.dataset.page === page);
    });
    renderPage(page, params);
    mainContent?.scrollTo(0, 0);
}

function renderPage(page, params = {}) {
    const pages = {
        home: renderHomePage,
        new: renderNewPage,
        top: renderTopPage,
        charts: renderChartsPage,
        artists: renderArtistsPage,
        albums: renderAlbumsPage,
        collections: renderCollectionsPage,
        genres: renderGenresPage,
        genre: () => renderGenrePage(params.id),
        search: () => renderSearchPage(params.query),
        videos: renderVideosPage,
        ringtones: renderRingtonesPage,
        library: renderLibraryPage,
        favorites: renderFavoritesPage,
        history: renderHistoryPage,
        settings: renderSettingsPage,
        explore: renderExplorePage,
        artist: () => renderArtistPage(params.id),
        album: () => renderAlbumPage(params.id),
        playlist: () => renderPlaylistPage(params.id),
        track: () => renderTrackPage(params.id),
        collection: () => renderCollectionPage(params.id),
        video: () => renderVideoPage(params.id)
    };
    (pages[page] || render404Page)();
}

function render404Page() {
    mainContent.innerHTML = `
        <div class="error-page">
            <div class="error-page__icon">
                <svg width="80" height="80" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>
                </svg>
            </div>
            <h1 class="error-page__title">Sahifa topilmadi</h1>
            <p class="error-page__desc">Kechirasiz, siz qidirayotgan sahifa mavjud emas yoki o'chirib tashlangan.</p>
            <button class="btn btn-primary" onclick="navigateTo('home')" style="max-width: 200px; margin: 2rem auto 0;">Bosh sahifaga qaytish</button>
        </div>
    `;
}

function renderSearchPage(query) {
    if (!query) return navigateTo('home');
    const q = query.toLowerCase();

    // Natijalarni qidirish
    const tracks = ALL_TRACKS.filter(t => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q));
    const artists = ARTISTS.filter(a => a.name.toLowerCase().includes(q));
    const albums = ALBUMS.filter(a => a.title.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q));

    mainContent.innerHTML = `
        <h1 class="page-title">"${query}" uchun qidiruv natijalari</h1>
        
        ${tracks.length ? `
            <section class="section">
                <div class="section__header">
                    <h2 class="section__title">Treyklar</h2>
                </div>
                <div class="track-list">
                    ${tracks.map((t, i) => renderTrackItem(t, i)).join('')}
                </div>
            </section>
        ` : ''}

        ${artists.length ? `
            <section class="section">
                <div class="section__header">
                    <h2 class="section__title">Artistlar</h2>
                </div>
                <div class="artist-grid">
                    ${artists.map(a => renderArtistCard(a)).join('')}
                </div>
            </section>
        ` : ''}

        ${albums.length ? `
            <section class="section">
                <div class="section__header">
                    <h2 class="section__title">Albomlar</h2>
                </div>
                <div class="album-grid">
                    ${albums.map(a => renderAlbumCard(a)).join('')}
                </div>
            </section>
        ` : ''}

        ${!tracks.length && !artists.length && !albums.length ? renderEmptyState('search') : ''}
    `;
}

function renderGenrePage(genreName) {
    const genre = CATEGORIES.find(c => c.name === genreName);
    const tracks = ALL_TRACKS.filter(t => t.genre === genreName);
    const artists = [...new Set(tracks.map(t => t.artistId))].map(id => ARTISTS.find(a => a.id === id)).filter(Boolean);
    const albums = ALBUMS.filter(a => tracks.some(t => t.albumId === a.id)).slice(0, 4);

    mainContent.innerHTML = `
        <div class="genre-hero" style="background: ${genre?.color || 'var(--color-bg-secondary)'}">
            <div class="genre-hero__overlay"></div>
            <div class="genre-hero__content">
                <span class="genre-hero__type">Janr</span>
                <h1 class="genre-hero__title">${genreName}</h1>
                <p class="genre-hero__desc">${tracks.length} ta trek bu janrda mavjud</p>
                <button class="genre-hero__play" onclick="playGenreTracks('${genreName}')">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                        <polygon points="5 3 19 12 5 21 5 3"/>
                    </svg>
                    Barchasini ijro etish
                </button>
            </div>
        </div>

        <section class="section">
            <div class="section__header">
                <h2 class="section__title">Mashhur Treyklar</h2>
            </div>
            <div class="track-list">
                ${tracks.slice(0, 5).map((t, i) => renderTrackItem(t, i)).join('')}
            </div>
        </section>

        ${artists.length ? `
            <section class="section">
                <div class="section__header">
                    <h2 class="section__title">Janr Artistlari</h2>
                </div>
                <div class="artist-grid">
                    ${artists.slice(0, 4).map(a => renderArtistCard(a)).join('')}
                </div>
            </section>
        ` : ''}

        ${albums.length ? `
            <section class="section">
                <div class="section__header">
                    <h2 class="section__title">Mashhur Albomlar</h2>
                </div>
                <div class="album-grid">
                    ${albums.map(a => renderAlbumCard(a)).join('')}
                </div>
            </section>
        ` : ''}
    `;
}

function playGenreTracks(genreName) {
    const tracks = ALL_TRACKS.filter(t => t.genre === genreName);
    if (tracks.length) {
        queue = tracks;
        playTrack(tracks[0].id);
        toast.success(`${genreName} janri ijro etilmoqda`);
    }
}

// ===== HOME =====
function renderHomePage() {
    mainContent.innerHTML = `
        <h1 class="page-title">Xayrli kun</h1>
        <div class="hero">
            <div class="hero__bg" style="background: ${FEATURED_ALBUM.cover};"></div>
            <div class="hero__overlay"></div>
            <div class="hero__content">
                <span class="hero__badge">${FEATURED_ALBUM.badge}</span>
                <h1 class="hero__title">${FEATURED_ALBUM.title}</h1>
                <h2 class="hero__subtitle">${FEATURED_ALBUM.subtitle}</h2>
                <p class="hero__description">${FEATURED_ALBUM.description}</p>
                <button class="hero__btn" onclick="playTrack(1)">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                    TINGLASH
                </button>
            </div>
        </div>
        <section class="section">
            <div class="section__header">
                <h2 class="section__title">Trenddagi Taronalar</h2>
                <a class="section__link" onclick="navigateTo('charts')">Barchasi</a>
            </div>
            <div class="track-list">${ALL_TRACKS.slice(0, 5).map((t, i) => renderTrackItem(t, i)).join('')}</div>
        </section>
        <section class="section">
            <div class="section__header">
                <h2 class="section__title">Mashhur Artistlar</h2>
                <a class="section__link" onclick="navigateTo('artists')">Barchasi</a>
            </div>
            <div class="artist-grid">${ARTISTS.slice(0, 4).map(a => renderArtistCard(a)).join('')}</div>
        </section>
        <section class="section">
            <div class="section__header">
                <h2 class="section__title">Yangi Albomlar</h2>
                <a class="section__link" onclick="navigateTo('albums')">Barchasi</a>
            </div>
            <div class="album-grid">${ALBUMS.slice(0, 4).map(a => renderAlbumCard(a)).join('')}</div>
        </section>
    `;
}

// ===== NEW MUSIC =====
function renderNewPage() {
    const newTracks = ALL_TRACKS.slice().sort((a, b) => new Date(b.uploadDate) - new Date(a.uploadDate));
    mainContent.innerHTML = `
        <h1 class="page-title">Yangi Musiqa</h1>
        <p class="page-subtitle">Eng so'nggi qo'shilgan taronalar</p>
        <div class="track-list">${newTracks.map((t, i) => renderTrackItem(t, i, true)).join('')}</div>
    `;
}

// ===== TOP MUSIC =====
function renderTopPage() {
    mainContent.innerHTML = `
        <h1 class="page-title">Top Musiqa</h1>
        <div class="filter-tabs">
            <button class="filter-tab active" onclick="filterTop('week')">7 kun</button>
            <button class="filter-tab" onclick="filterTop('month')">30 kun</button>
            <button class="filter-tab" onclick="filterTop('year')">1 yil</button>
        </div>
        <div class="track-list">${CHARTS.weekly.map((t, i) => renderTrackItem(t, i, true, true)).join('')}</div>
    `;
}

// ===== CHARTS =====
function renderChartsPage() {
    mainContent.innerHTML = `
        <h1 class="page-title">Top 30 Chart</h1>
        <p class="page-subtitle">O'zbekistonning eng mashhur qo'shiqlari</p>
        <div class="track-list">${CHARTS.top30.slice(0, 30).map((t, i) => renderTrackItem(t, i, true, true)).join('')}</div>
    `;
}

// ===== ARTISTS =====
function renderArtistsPage() {
    mainContent.innerHTML = `
        <h1 class="page-title">Artistlar</h1>
        <div class="artist-grid">${ARTISTS.map(a => renderArtistCard(a)).join('')}</div>
    `;
}

// ===== ARTIST PAGE =====
function renderArtistPage(id) {
    const artist = ARTISTS.find(a => a.id === parseInt(id));
    if (!artist) return navigateTo('artists');
    const artistTracks = ALL_TRACKS.filter(t => t.artistId === artist.id);
    const artistAlbums = ALBUMS.filter(a => a.artistId === artist.id);
    const topTracks = artistTracks.slice().sort((a, b) => b.plays - a.plays).slice(0, 5);
    const similarArtists = ARTISTS.filter(a => a.id !== artist.id && a.role === artist.role).slice(0, 4);

    mainContent.innerHTML = `
        <!-- Artist Hero -->
        <div class="artist-hero">
            <div class="artist-hero__bg" style="background: ${artist.color};"></div>
            <div class="artist-hero__overlay"></div>
            <div class="artist-hero__content">
                <div class="artist-hero__avatar" style="background: ${artist.color};">${artist.avatar}</div>
                <div class="artist-hero__info">
                    ${artist.verified ? '<span class="artist-hero__verified"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg> Tasdiqlangan artist</span>' : ''}
                    <h1 class="artist-hero__name">${artist.name}</h1>
                    <p class="artist-hero__role">${artist.role}</p>
                    <div class="artist-hero__stats">
                        <div class="artist-stat">
                            <strong>${formatNumber(artist.monthlyListeners)}</strong>
                            <span>Oylik tinglovchilar</span>
                        </div>
                        <div class="artist-stat">
                            <strong>${formatNumber(artist.followers)}</strong>
                            <span>Obunachilar</span>
                        </div>
                        <div class="artist-stat">
                            <strong>${artistTracks.length}</strong>
                            <span>Qo'shiqlar</span>
                        </div>
                        <div class="artist-stat">
                            <strong>${artistAlbums.length}</strong>
                            <span>Albomlar</span>
                        </div>
                    </div>
                    <div class="artist-hero__actions">
                        <button class="artist-action-btn artist-action-btn--primary" onclick="playArtist(${artist.id})">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                            Ijro etish
                        </button>
                        <button class="artist-action-btn">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>
                            Obuna bo'lish
                        </button>
                        <button class="artist-action-btn">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
                            Ulashish
                        </button>
                        <button class="artist-action-btn">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>
                        </button>
                    </div>
                </div>
            </div>
        </div>

        <!-- Artist Tabs -->
        <div class="artist-tabs">
            <button class="artist-tab active" onclick="switchArtistTab('overview')">Umumiy</button>
            <button class="artist-tab" onclick="switchArtistTab('songs')">Qo'shiqlar</button>
            <button class="artist-tab" onclick="switchArtistTab('albums')">Albomlar</button>
            <button class="artist-tab" onclick="switchArtistTab('about')">Haqida</button>
        </div>

        <!-- Tab Panels -->
        <div class="artist-content">
            <!-- Overview Tab -->
            <div class="artist-panel active" id="overviewPanel">
                ${topTracks.length ? `
                    <section class="section">
                        <div class="section__header">
                            <h2 class="section__title">Mashhur Qo'shiqlar</h2>
                        </div>
                        <div class="track-list">${topTracks.map((t, i) => renderTrackItem(t, i, false, true)).join('')}</div>
                    </section>
                ` : ''}
                
                ${artistAlbums.length ? `
                    <section class="section">
                        <div class="section__header">
                            <h2 class="section__title">Albomlar</h2>
                            <a class="section__link" onclick="switchArtistTab('albums')">Barchasi</a>
                        </div>
                        <div class="album-grid">${artistAlbums.slice(0, 4).map(a => renderAlbumCard(a)).join('')}</div>
                    </section>
                ` : ''}
                
                ${artist.bio ? `
                    <section class="section">
                        <div class="section__header">
                            <h2 class="section__title">Artist Haqida</h2>
                        </div>
                        <div class="artist-bio">
                            <p>${artist.bio}</p>
                        </div>
                    </section>
                ` : ''}
                
                ${similarArtists.length ? `
                    <section class="section">
                        <div class="section__header">
                            <h2 class="section__title">O'xshash Artistlar</h2>
                        </div>
                        <div class="artist-grid">${similarArtists.map(a => renderArtistCard(a)).join('')}</div>
                    </section>
                ` : ''}
            </div>

            <!-- Songs Tab -->
            <div class="artist-panel" id="songsPanel">
                ${artistTracks.length ? `
                    <div class="section">
                        <div class="section__header">
                            <h2 class="section__title">Barcha Qo'shiqlar (${artistTracks.length})</h2>
                        </div>
                        <div class="filter-tabs">
                            <button class="filter-tab active" onclick="filterArtistTracks('popular', ${artist.id})">Mashhur</button>
                            <button class="filter-tab" onclick="filterArtistTracks('recent', ${artist.id})">So'nggi</button>
                            <button class="filter-tab" onclick="filterArtistTracks('oldest', ${artist.id})">Eski</button>
                        </div>
                        <div class="track-list" id="artistTrackList">${artistTracks.sort((a, b) => b.plays - a.plays).map((t, i) => renderTrackItem(t, i, true)).join('')}</div>
                    </div>
                ` : '<div class="empty-state"><h3 class="empty-state__title">Qo\'shiqlar yo\'q</h3></div>'}
            </div>

            <!-- Albums Tab -->
            <div class="artist-panel" id="albumsPanel">
                ${artistAlbums.length ? `
                    <div class="section">
                        <div class="section__header">
                            <h2 class="section__title">Albomlar (${artistAlbums.length})</h2>
                        </div>
                        <div class="album-grid">${artistAlbums.map(a => renderAlbumCard(a)).join('')}</div>
                    </div>
                ` : '<div class="empty-state"><h3 class="empty-state__title">Albomlar yo\'q</h3></div>'}
            </div>

            <!-- About Tab -->
            <div class="artist-panel" id="aboutPanel">
                <div class="artist-about">
                    <div class="artist-about__section">
                        <h3>Artist Haqida</h3>
                        <p>${artist.bio || 'Artist haqida ma\'lumot hali qo\'shilmagan'}</p>
                    </div>
                    
                    <div class="artist-about__stats-grid">
                        <div class="artist-about__stat-card">
                            <div class="artist-about__stat-icon" style="background: var(--gradient-gold);">
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                            </div>
                            <div class="artist-about__stat-info">
                                <strong>${formatNumber(artistTracks.reduce((sum, t) => sum + t.plays, 0))}</strong>
                                <span>Jami tinglashlar</span>
                            </div>
                        </div>
                        
                        <div class="artist-about__stat-card">
                            <div class="artist-about__stat-icon" style="background: var(--gradient-pink);">
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                            </div>
                            <div class="artist-about__stat-info">
                                <strong>${formatNumber(artistTracks.reduce((sum, t) => sum + t.likeCount, 0))}</strong>
                                <span>Jami yoqtirishlar</span>
                            </div>
                        </div>
                        
                        <div class="artist-about__stat-card">
                            <div class="artist-about__stat-icon" style="background: var(--gradient-blue);">
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/></svg>
                            </div>
                            <div class="artist-about__stat-info">
                                <strong>${artistTracks.length}</strong>
                                <span>Qo'shiqlar soni</span>
                            </div>
                        </div>
                        
                        <div class="artist-about__stat-card">
                            <div class="artist-about__stat-icon" style="background: var(--gradient-purple);">
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/></svg>
                            </div>
                            <div class="artist-about__stat-info">
                                <strong>${artistAlbums.length}</strong>
                                <span>Albomlar soni</span>
                            </div>
                        </div>
                    </div>
                    
                    <div class="artist-about__section">
                        <h3>Janrlar</h3>
                        <div class="artist-about__tags">
                            ${[...new Set(artistTracks.map(t => t.genre))].map(g => `<span class="artist-tag">${g}</span>`).join('')}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;
}

function switchArtistTab(tabName) {
    document.querySelectorAll('.artist-tab').forEach((tab, i) => {
        const isActive = ['overview', 'songs', 'albums', 'about'].indexOf(tabName) === i;
        tab.classList.toggle('active', isActive);
    });

    document.querySelectorAll('.artist-panel').forEach((panel, i) => {
        const isActive = ['overview', 'songs', 'albums', 'about'].indexOf(tabName) === i;
        panel.classList.toggle('active', isActive);
    });
}

function filterArtistTracks(filter, artistId) {
    const artist = ARTISTS.find(a => a.id === artistId);
    if (!artist) return;

    let tracks = ALL_TRACKS.filter(t => t.artistId === artistId);

    if (filter === 'popular') {
        tracks.sort((a, b) => b.plays - a.plays);
    } else if (filter === 'recent') {
        tracks.sort((a, b) => new Date(b.uploadDate) - new Date(a.uploadDate));
    } else if (filter === 'oldest') {
        tracks.sort((a, b) => new Date(a.uploadDate) - new Date(b.uploadDate));
    }

    document.getElementById('artistTrackList').innerHTML = tracks.map((t, i) => renderTrackItem(t, i, true)).join('');

    document.querySelectorAll('#songsPanel .filter-tab').forEach((tab, i) => {
        tab.classList.toggle('active', ['popular', 'recent', 'oldest'].indexOf(filter) === i);
    });
}


// ===== ALBUMS =====
function renderAlbumsPage() {
    mainContent.innerHTML = `
        <h1 class="page-title">Albomlar</h1>
        <div class="album-grid">${ALBUMS.map(a => renderAlbumCard(a)).join('')}</div>
    `;
}

// ===== ALBUM PAGE =====
function renderAlbumPage(id) {
    const album = ALBUMS.find(a => a.id === parseInt(id));
    if (!album) return navigateTo('albums');
    const albumTracks = ALL_TRACKS.filter(t => album.tracks.includes(t.id));
    const artist = ARTISTS.find(a => a.id === album.artistId);
    const otherAlbums = ALBUMS.filter(a => a.artistId === album.artistId && a.id !== album.id).slice(0, 4);
    const totalDuration = albumTracks.reduce((sum, t) => sum + t.durationSec, 0);
    const totalPlays = albumTracks.reduce((sum, t) => sum + t.plays, 0);
    const totalLikes = albumTracks.reduce((sum, t) => sum + t.likeCount, 0);

    mainContent.innerHTML = `
        <!-- Album Hero -->
        <div class="album-hero">
            <div class="album-hero__bg" style="background: ${album.cover};"></div>
            <div class="album-hero__overlay"></div>
            <div class="album-hero__content">
                <div class="album-hero__cover" style="background: ${album.cover};">
                    <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                        <circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/>
                    </svg>
                </div>
                <div class="album-hero__info">
                    <span class="album-hero__type">Albom</span>
                    <h1 class="album-hero__title">${album.title}</h1>
                    <p class="album-hero__artist" onclick="navigateTo('artist', {id: ${album.artistId}})">${album.artist}</p>
                    <div class="album-hero__meta">
                        <span>${album.year}</span>
                        <span>•</span>
                        <span>${album.trackCount} ta trek</span>
                        <span>•</span>
                        <span>${Math.floor(totalDuration / 60)} daqiqa</span>
                    </div>
                    <div class="album-hero__stats">
                        <div class="album-stat">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                                <polygon points="5 3 19 12 5 21 5 3"/>
                            </svg>
                            <span>${formatNumber(totalPlays)} tinglash</span>
                        </div>
                        <div class="album-stat">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
                            </svg>
                            <span>${formatNumber(totalLikes)}</span>
                        </div>
                    </div>
                    <div class="album-hero__actions">
                        <button class="album-action-btn album-action-btn--primary" onclick="playAlbum(${album.id})">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                                <polygon points="5 3 19 12 5 21 5 3"/>
                            </svg>
                            Ijro etish
                        </button>
                        <button class="album-action-btn">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
                            </svg>
                            Saqlash
                        </button>
                        <button class="album-action-btn" onclick="addAlbumToPlaylist(${album.id})">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
                            </svg>
                        </button>
                        <button class="album-action-btn">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>
                                <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/>
                                <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>
                            </svg>
                        </button>
                        <button class="album-action-btn">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>
                            </svg>
                        </button>
                    </div>
                </div>
            </div>
        </div>

        <!-- Album Content -->
        <div class="album-content">
            <!-- Track List -->
            <section class="section">
                <div class="section__header">
                    <h2 class="section__title">Treyklar</h2>
                </div>
                <div class="track-list">
                    ${albumTracks.map((t, i) => renderTrackItem(t, i)).join('')}
                </div>
            </section>

            <!-- Album Info -->
            <section class="section">
                <div class="album-info-grid">
                    <div class="album-info-card">
                        <h3>Albom haqida</h3>
                        <div class="album-info-details">
                            <div class="album-info-item">
                                <span class="album-info-label">Artist:</span>
                                <span class="album-info-value" onclick="navigateTo('artist', {id: ${album.artistId}})">${album.artist}</span>
                            </div>
                            <div class="album-info-item">
                                <span class="album-info-label">Chiqarilgan:</span>
                                <span class="album-info-value">${album.year}</span>
                            </div>
                            <div class="album-info-item">
                                <span class="album-info-label">Treyklar:</span>
                                <span class="album-info-value">${album.trackCount} ta qo'shiq</span>
                            </div>
                            <div class="album-info-item">
                                <span class="album-info-label">Davomiyligi:</span>
                                <span class="album-info-value">${Math.floor(totalDuration / 60)} daqiqa ${totalDuration % 60} soniya</span>
                            </div>
                            <div class="album-info-item">
                                <span class="album-info-label">Janr:</span>
                                <span class="album-info-value">${[...new Set(albumTracks.map(t => t.genre))].join(', ')}</span>
                            </div>
                        </div>
                    </div>

                    <div class="album-info-card">
                        <h3>Statistika</h3>
                        <div class="album-stats-grid">
                            <div class="album-stat-item">
                                <div class="album-stat-icon" style="background: var(--gradient-gold);">
                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                                        <polygon points="5 3 19 12 5 21 5 3"/>
                                    </svg>
                                </div>
                                <div class="album-stat-info">
                                    <strong>${formatNumber(totalPlays)}</strong>
                                    <span>Jami tinglashlar</span>
                                </div>
                            </div>
                            <div class="album-stat-item">
                                <div class="album-stat-icon" style="background: var(--gradient-pink);">
                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                        <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
                                    </svg>
                                </div>
                                <div class="album-stat-info">
                                    <strong>${formatNumber(totalLikes)}</strong>
                                    <span>Yoqtirishlar</span>
                                </div>
                            </div>
                            <div class="album-stat-item">
                                <div class="album-stat-icon" style="background: var(--gradient-blue);">
                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                                        <circle cx="12" cy="12" r="10"/>
                                    </svg>
                                </div>
                                <div class="album-stat-info">
                                    <strong>${albumTracks.length}</strong>
                                    <span>Treyklar</span>
                                </div>
                            </div>
                            <div class="album-stat-item">
                                <div class="album-stat-icon" style="background: var(--gradient-purple);">
                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                        <circle cx="12" cy="12" r="10"/>
                                        <polyline points="12 6 12 12 16 14"/>
                                    </svg>
                                </div>
                                <div class="album-stat-info">
                                    <strong>${Math.floor(totalDuration / 60)}</strong>
                                    <span>Daqiqa</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            <!-- Other Albums by Artist -->
            ${otherAlbums.length ? `
                <section class="section">
                    <div class="section__header">
                        <h2 class="section__title">${album.artist} - Boshqa Albomlar</h2>
                        <a class="section__link" onclick="navigateTo('artist', {id: ${album.artistId}})">Barchasi</a>
                    </div>
                    <div class="album-grid">
                        ${otherAlbums.map(a => renderAlbumCard(a)).join('')}
                    </div>
                </section>
            ` : ''}
        </div>
    `;
}

function addAlbumToPlaylist(albumId) {
    alert('Albom pleylistga qo\'shilmoqda...');
}


// ===== COLLECTIONS =====
function renderCollectionsPage() {
    mainContent.innerHTML = `
        <h1 class="page-title">To'plamlar</h1>
        <p class="page-subtitle">Kayfiyat va mavsum bo'yicha tanlangan musiqa</p>
        <div class="collection-grid">${COLLECTIONS.map(c => `
            <div class="collection-card" style="background: ${c.color};" onclick="navigateTo('collection', {id: ${c.id}})">
                <svg class="collection-card__icon" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>
                </svg>
                <div class="collection-card__content">
                    <h3 class="collection-card__title">${c.name}</h3>
                    <p class="collection-card__desc">${c.description}</p>
                    <span class="collection-card__count">${c.trackCount} ta trek</span>
                </div>
            </div>
        `).join('')}</div>
    `;
}

function renderCollectionPage(id) {
    const collection = COLLECTIONS.find(c => c.id === parseInt(id));
    if (!collection) return navigateTo('collections');

    // Get random tracks for this collection
    const collectionTracks = ALL_TRACKS.slice().sort(() => 0.5 - Math.random()).slice(0, collection.trackCount);
    const totalDuration = collectionTracks.reduce((sum, t) => sum + t.durationSec, 0);

    mainContent.innerHTML = `
        <!-- Collection Hero -->
        <div class="collection-hero" style="background: ${collection.color};">
            <div class="collection-hero__overlay"></div>
            <div class="collection-hero__content">
                <div class="collection-hero__icon">
                    <svg width="72" height="72" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                        <path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>
                    </svg>
                </div>
                <div class="collection-hero__info">
                    <span class="collection-hero__type">To'plam</span>
                    <h1 class="collection-hero__title">${collection.name}</h1>
                    <p class="collection-hero__desc">${collection.description}</p>
                    <div class="collection-hero__meta">
                        <span>${collection.trackCount} ta trek</span>
                        <span>•</span>
                        <span>${Math.floor(totalDuration / 60)} daqiqa</span>
                    </div>
                    <div class="collection-hero__actions">
                        <button class="collection-action-btn collection-action-btn--primary" onclick="playCollection(${collection.id})">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                                <polygon points="5 3 19 12 5 21 5 3"/>
                            </svg>
                            Ijro etish
                        </button>
                        <button class="collection-action-btn">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
                            </svg>
                            Saqlash
                        </button>
                        <button class="collection-action-btn">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>
                                <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/>
                                <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>
                            </svg>
                            Ulashish
                        </button>
                    </div>
                </div>
            </div>
        </div>

        <!-- Tracks -->
        <section class="section">
            <div class="section__header">
                <h2 class="section__title">Tanlangan treyklar</h2>
            </div>
            <div class="track-list">
                ${collectionTracks.map((t, i) => renderTrackItem(t, i)).join('')}
            </div>
        </section>

        <!-- Other Collections -->
        <section class="section">
            <div class="section__header">
                <h2 class="section__title">Boshqa to'plamlar</h2>
                <a class="section__link" onclick="navigateTo('collections')">Barchasi</a>
            </div>
            <div class="collection-grid">
                ${COLLECTIONS.filter(c => c.id !== collection.id).slice(0, 4).map(c => `
                    <div class="collection-card" style="background: ${c.color};" onclick="navigateTo('collection', {id: ${c.id}})">
                        <svg class="collection-card__icon" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                            <path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>
                        </svg>
                        <div class="collection-card__content">
                            <h3 class="collection-card__title">${c.name}</h3>
                            <p class="collection-card__desc">${c.description}</p>
                            <span class="collection-card__count">${c.trackCount} ta trek</span>
                        </div>
                    </div>
                `).join('')}
            </div>
        </section>
    `;
}

function playCollection(collectionId) {
    const collection = COLLECTIONS.find(c => c.id === collectionId);
    if (collection) {
        const tracks = ALL_TRACKS.slice().sort(() => 0.5 - Math.random()).slice(0, collection.trackCount);
        queue = tracks;
        playTrack(tracks[0].id);
    }
}


// ===== GENRES =====
function renderGenresPage() {
    mainContent.innerHTML = `
        <h1 class="page-title">Janrlar</h1>
        <div class="category-grid">${CATEGORIES.map(c => `
            <div class="category-card" style="background: ${c.color};" onclick="navigateTo('genre', {id: '${c.name}'})">
                <span class="category-card__title">${c.name}</span>
                <svg class="category-card__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/></svg>
            </div>
        `).join('')}</div>
    `;
}

// ===== VIDEOS =====
function renderVideosPage() {
    mainContent.innerHTML = `
        <h1 class="page-title">Videolar</h1>
        <p class="page-subtitle">Eng so'nggi video kliplar</p>
        <div class="video-grid">${VIDEOS.map(v => `
            <div class="video-card" onclick="navigateTo('video', {id: ${v.id}})">
                <div class="video-card__cover" style="background: ${v.cover};">
                    <div class="video-card__play">
                        <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor">
                            <polygon points="5 3 19 12 5 21 5 3"/>
                        </svg>
                    </div>
                    <span class="video-card__duration">${v.duration}</span>
                </div>
                <div class="video-card__info">
                    <h3 class="video-card__title">${v.title}</h3>
                    <p class="video-card__meta">${v.artist} • ${formatNumber(v.views)} ko'rish</p>
                </div>
            </div>
        `).join('')}</div>
    `;
}

function renderVideoPage(id) {
    const video = VIDEOS.find(v => v.id === parseInt(id));
    if (!video) return navigateTo('videos');

    const artist = ARTISTS.find(a => a.name === video.artist);
    const relatedVideos = VIDEOS.filter(v => v.artist === video.artist && v.id !== video.id).slice(0, 4);
    const track = ALL_TRACKS.find(t => t.title === video.title.replace(' - Official Video', ''));

    mainContent.innerHTML = `
        <!-- Video Player -->
        <div class="video-player">
            <div class="video-player__screen" style="background: ${video.cover};">
                <div class="video-player__overlay"></div>
                <button class="video-player__play">
                    <svg width="64" height="64" viewBox="0 0 24 24" fill="currentColor">
                        <polygon points="5 3 19 12 5 21 5 3"/>
                    </svg>
                </button>
            </div>
        </div>

        <!-- Video Info -->
        <div class="video-info">
            <div class="video-info__header">
                <h1 class="video-info__title">${video.title}</h1>
                <div class="video-info__stats">
                    <span>${formatNumber(video.views)} ko'rish</span>
                </div>
            </div>
            
            <div class="video-info__artist" onclick="${artist ? `navigateTo('artist', {id: ${artist.id}})` : ''}">
                <div class="video-info__artist-avatar" style="background: ${artist?.color || 'linear-gradient(135deg, #3b82f6 0%, #1e40af 100%)'};">
                    ${artist?.avatar || video.artist.substring(0, 1)}
                </div>
                <div class="video-info__artist-info">
                    <h3>${video.artist}</h3>
                    ${artist ? `<p>${formatNumber(artist.followers)} obunachilar</p>` : ''}
                </div>
                <button class="video-info__subscribe">Obuna bo'lish</button>
            </div>

            <div class="video-info__actions">
                <button class="video-action-btn">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
                    </svg>
                    Yoqtirish
                </button>
                ${track ? `
                    <button class="video-action-btn" onclick="playTrack(${track.id})">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/>
                        </svg>
                        Tingla sh
                    </button>
                ` : ''}
                <button class="video-action-btn">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>
                        <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/>
                        <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>
                    </svg>
                    Ulashish
                </button>
                <button class="video-action-btn">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                        <polyline points="7 10 12 15 17 10"/>
                        <line x1="12" y1="15" x2="12" y2="3"/>
                    </svg>
                    Yuklab olish
                </button>
            </div>
        </div>

        <!-- Related Videos -->
        ${relatedVideos.length ? `
            <section class="section">
                <div class="section__header">
                    <h2 class="section__title">${video.artist} - Boshqa Videolar</h2>
                    ${artist ? `<a class="section__link" onclick="navigateTo('artist', {id: ${artist.id}})">Barchasi</a>` : ''}
                </div>
                <div class="video-grid">
                    ${relatedVideos.map(v => `
                        <div class="video-card" onclick="navigateTo('video', {id: ${v.id}})">
                            <div class="video-card__cover" style="background: ${v.cover};">
                                <div class="video-card__play">
                                    <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor">
                                        <polygon points="5 3 19 12 5 21 5 3"/>
                                    </svg>
                                </div>
                                <span class="video-card__duration">${v.duration}</span>
                            </div>
                            <div class="video-card__info">
                                <h3 class="video-card__title">${v.title}</h3>
                                <p class="video-card__meta">${v.artist} • ${formatNumber(v.views)} ko'rish</p>
                            </div>
                        </div>
                    `).join('')}
                </div>
            </section>
        ` : ''}

        <!-- Other Videos -->
        <section class="section">
            <div class="section__header">
                <h2 class="section__title">Boshqa Videolar</h2>
                <a class="section__link" onclick="navigateTo('videos')">Barchasi</a>
            </div>
            <div class="video-grid">
                ${VIDEOS.filter(v => v.id !== video.id).slice(0, 4).map(v => `
                    <div class="video-card" onclick="navigateTo('video', {id: ${v.id}})">
                        <div class="video-card__cover" style="background: ${v.cover};">
                            <div class="video-card__play">
                                <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor">
                                    <polygon points="5 3 19 12 5 21 5 3"/>
                                </svg>
                            </div>
                            <span class="video-card__duration">${v.duration}</span>
                        </div>
                        <div class="video-card__info">
                            <h3 class="video-card__title">${v.title}</h3>
                            <p class="video-card__meta">${v.artist} • ${formatNumber(v.views)} ko'rish</p>
                        </div>
                    </div>
                `).join('')}
            </div>
        </section>
    `;
}


// ===== RINGTONES =====
function renderRingtonesPage() {
    mainContent.innerHTML = `
        <div class="ringtones-hero">
            <h1 class="ringtones-hero__title">Ringtonlar</h1>
            <p class="ringtones-hero__desc">Telefoningiz uchun eng sara qo'ng'iroq ohanglari</p>
        </div>

        <section class="section">
            <div class="section__header">
                <h2 class="section__title">Barcha Ringtonlar</h2>
                <div class="section__actions">
                    <button class="section__link">Eng ko'p yuklanganlar</button>
                </div>
            </div>
            <div class="ringtones-list">
                ${RINGTONES.map(r => `
                    <div class="ringtone-card">
                        <button class="ringtone-card__play" onclick="previewRingtone(${r.id}, this)">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                        </button>
                        <div class="ringtone-card__info">
                            <h3 class="ringtone-card__title">${r.title}</h3>
                            <p class="ringtone-card__meta">${r.artist} • ${r.duration} • ${formatNumber(r.downloads)} yuklab olish</p>
                        </div>
                        <div class="ringtone-card__actions">
                            <button class="ringtone-btn ringtone-btn--primary" onclick="downloadRingtone(${r.id})">Yuklab olish</button>
                            <button class="ringtone-btn" onclick="openModal('shareModal')">Ulashish</button>
                        </div>
                    </div>
                `).join('')}
            </div>
        </section>
    `;
}

let previewAudio = null;
let currentPreviewId = null;

function previewRingtone(id, btn) {
    if (currentPreviewId === id) {
        if (previewAudio) {
            if (previewAudio.paused) {
                previewAudio.play();
                toast.info('Rington davom etmoqda');
            } else {
                previewAudio.pause();
                toast.info('Rington to\'xtatildi');
            }
        }
        return;
    }

    if (previewAudio) {
        previewAudio.pause();
    }

    currentPreviewId = id;
    const ringtone = RINGTONES.find(r => r.id === id);

    // Aslida bu yerda ringtone fayli bo'ladi, biz simulyatsiya qilamiz
    toast.success(`"${ringtone.title}" ijro etilmoqda`);

    // Audio simulyatsiyasi (chunki haqiqiy URL yo'q)
    previewAudio = new Audio(); // Placeholder
    // previewAudio.src = `path/to/rings/${id}.mp3`;
}

function downloadRingtone(id) {
    const ringtone = RINGTONES.find(r => r.id === id);
    toast.success(`"${ringtone.title}" yuklab olinmoqda...`);
}

// ===== LIBRARY =====
function renderLibraryPage() {
    mainContent.innerHTML = `
        <h1 class="page-title">Mening Musiqam</h1>
        <div class="filter-tabs">
            <button class="filter-tab active">Pleylistlar</button>
            <button class="filter-tab" onclick="navigateTo('favorites')">Sevimlilar</button>
            <button class="filter-tab" onclick="navigateTo('history')">Tarix</button>
        </div>
        <div class="playlist-grid">
            <div class="playlist-card--add" onclick="openModal('createPlaylistModal')">
                <div class="playlist-card--add__icon">+</div>
                <span>Yangi Pleylist</span>
            </div>
            ${MY_PLAYLISTS.map(p => renderPlaylistCard(p)).join('')}
        </div>
    `;
}

// ===== FAVORITES =====
function renderFavoritesPage() {
    const liked = ALL_TRACKS.filter(t => t.liked);
    mainContent.innerHTML = `
        <h1 class="page-title">Sevimlilar</h1>
        ${liked.length ? `<div class="track-list">${liked.map((t, i) => renderTrackItem(t, i)).join('')}</div>` : `
            <div class="empty-state">
                <div class="empty-state__icon"><svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg></div>
                <h3 class="empty-state__title">Sevimlilar bo'sh</h3>
                <p>Yoqtirgan qo'shiqlaringizni ❤️ bosib qo'shing</p>
            </div>
        `}
    `;
}

// ===== HISTORY =====
function renderHistoryPage() {
    mainContent.innerHTML = `
        <h1 class="page-title">Tinglash Tarixi</h1>
        <p class="page-subtitle">So'nggi tinglangan qo'shiqlar</p>
        ${USER.recentlyPlayed?.length ? `<div class="track-list">${USER.recentlyPlayed.map((t, i) => renderTrackItem(t, i)).join('')}</div>` : `
            <div class="empty-state">
                <div class="empty-state__icon"><svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg></div>
                <h3 class="empty-state__title">Tarix bo'sh</h3>
                <p>Qo'shiqlarni tinglashni boshlang</p>
            </div>
        `}
    `;
}

// ===== SETTINGS =====
function renderSettingsPage() {
    mainContent.innerHTML = `
        <h1 class="page-title">Sozlamalar</h1>
        <div class="settings-section">
            <div class="settings-profile" onclick="${USER.isLoggedIn ? '' : 'openModal("loginModal")'}">
                <div class="settings-profile__avatar">${USER.isLoggedIn ? USER.avatar : '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>'}</div>
                <div class="settings-profile__info">
                    <h3 class="settings-profile__name">${USER.isLoggedIn ? USER.name : 'Kirish'}</h3>
                    <span class="settings-profile__status">${USER.isLoggedIn ? (USER.isPremium ? 'Premium' : 'Bepul') : 'Hisobga kiring'}</span>
                </div>
                ${USER.isLoggedIn ? '<button class="settings-profile__btn">Tahrirlash</button>' : ''}
            </div>
        </div>
        <div class="settings-section">
            <div class="settings-item"><div class="settings-item__left"><svg class="settings-item__icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg><span class="settings-item__label">Ilova Tili</span></div><div class="settings-item__value">${USER.language} <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg></div></div>
            <div class="settings-item" onclick="openModal('eqModal')"><div class="settings-item__left"><svg class="settings-item__icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/></svg><span class="settings-item__label">Ekvalaizer</span></div><div class="settings-item__value"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="transform: rotate(-90deg)"><polyline points="6 9 12 15 18 9"/></svg></div></div>
            <div class="settings-item"><div class="settings-item__left"><svg class="settings-item__icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/></svg><span class="settings-item__label">Audio Sifati</span></div><div class="settings-item__value settings-item__value--success">${AUDIO_QUALITY.find(q => q.id === currentAudioQuality)?.name}</div></div>
            <div class="settings-item"><div class="settings-item__left"><svg class="settings-item__icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg><span class="settings-item__label">Yuklab olishlar</span></div><div class="settings-item__value"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="transform: rotate(-90deg)"><polyline points="6 9 12 15 18 9"/></svg></div></div>
            ${USER.isLoggedIn ? '<div class="settings-item settings-item--danger" onclick="handleLogout()"><div class="settings-item__left"><svg class="settings-item__icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg><span class="settings-item__label">Chiqish</span></div></div>' : ''}
        </div>
    `;
}

// ===== EXPLORE =====
function renderExplorePage() {
    mainContent.innerHTML = `
        <h1 class="page-title">Kashf qiling</h1>
        
        <div class="explore-search" onclick="openSearchOverlay()">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <span>Nima tinglashni xohlaysiz?</span>
        </div>

        <section class="section">
            <div class="section__header">
                <h2 class="section__title">Barchasini ko'rib chiqing</h2>
            </div>
            <div class="category-grid">
                ${CATEGORIES.map(c => `
                    <div class="category-card" style="background: ${c.color};" onclick="navigateTo('genre', {id: '${c.name}'})">
                        <span class="category-card__title">${c.name}</span>
                        <svg class="category-card__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                            <circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/>
                        </svg>
                    </div>
                `).join('')}
            </div>
        </section>

        <section class="section">
            <div class="section__header">
                <h2 class="section__title">Sizga yoqishi mumkin</h2>
                <a class="section__link" onclick="navigateTo('collections')">Barchasi</a>
            </div>
            <div class="collection-grid">
                ${COLLECTIONS.slice(0, 4).map(c => renderCollectionCard(c)).join('')}
            </div>
        </section>
    `;
}

// ===== RENDERERS =====
function renderTrackItem(track, idx, showDate = false, showChart = false) {
    const isActive = currentTrack?.id === track.id;
    const chartClass = idx === 0 ? 'gold' : idx === 1 ? 'silver' : idx === 2 ? 'bronze' : '';
    return `
        <div class="track-item ${isActive ? 'active' : ''}">
            <div class="track-item__left" onclick="playTrack(${track.id})">
                ${showChart ? `<span class="chart-number ${chartClass}">${idx + 1}</span>` : `<span class="track-item__index">${idx + 1}</span>`}
                <svg class="track-item__play" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                <div class="track-item__cover" style="background: ${track.cover};"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/></svg></div>
                <div class="track-item__info">
                    <h4 class="track-item__title" onclick="event.stopPropagation(); navigateTo('track', {id: ${track.id}});">${track.title}</h4>
                    <p class="track-item__artist">${track.artist}</p>
                </div>
            </div>
            <div class="track-item__right">
                <div class="track-item__stats"><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg> ${formatNumber(track.plays)}</div>
                <button class="track-item__like ${track.liked ? 'liked' : ''}" onclick="toggleLike(${track.id}, event)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg></button>
                <button class="track-item__download" onclick="downloadTrack(${track.id}, event)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg></button>
                <button class="track-item__menu" onclick="openContextMenu(event, ${track.id})"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg></button>
                <span class="track-item__duration">${track.duration}</span>
            </div>
        </div>
    `;
}

function renderArtistCard(artist) {
    return `
        <div class="artist-card" onclick="navigateTo('artist', {id: ${artist.id}})">
            <div class="artist-card__avatar" style="background: ${artist.color};">${artist.avatar}</div>
            <h3 class="artist-card__name">${artist.verified ? '<span class="artist-card__verified">' + artist.name + ' <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg></span>' : artist.name}</h3>
            <p class="artist-card__role">${artist.role}</p>
        </div>
    `;
}

function renderAlbumCard(album) {
    return `
        <div class="album-card" onclick="navigateTo('album', {id: ${album.id}})">
            <div class="album-card__cover" style="background: ${album.cover};"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/></svg>
                <div class="album-card__play"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg></div>
            </div>
            <h3 class="album-card__title">${album.title}</h3>
            <p class="album-card__artist">${album.artist} • ${album.year}</p>
        </div>
    `;
}

function renderPlaylistCard(playlist) {
    return `
        <div class="playlist-card" onclick="navigateTo('playlist', {id: ${playlist.id}})">
            <div class="playlist-card__cover" style="background: ${playlist.color};"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>
                <div class="playlist-card__play"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg></div>
            </div>
            <h3 class="playlist-card__title">${playlist.title}</h3>
            <p class="playlist-card__count">${playlist.count} ta trek</p>
        </div>
    `;
}

function renderSidebarPlaylists() {
    const el = document.getElementById('sidebarPlaylists');
    if (el) el.innerHTML = MY_PLAYLISTS.map(p => `<div class="sidebar__playlist-item" onclick="navigateTo('playlist', {id: ${p.id}})">${p.title}</div>`).join('');
}

function renderPlaylistPage(id) {
    const playlist = MY_PLAYLISTS.find(p => p.id === parseInt(id));
    if (!playlist) return navigateTo('library');

    const tracks = playlist.tracks.map(tid => ALL_TRACKS.find(t => t.id === tid)).filter(Boolean);
    const totalDuration = tracks.reduce((sum, t) => sum + t.durationSec, 0);
    const totalPlays = tracks.reduce((sum, t) => sum + t.plays, 0);
    const totalLikes = tracks.reduce((sum, t) => sum + (t.liked ? 1 : 0), 0);

    // Get creators (unique artists)
    const creators = [...new Set(tracks.map(t => t.artist))];

    mainContent.innerHTML = `
        <!-- Playlist Hero -->
        <div class="playlist-hero" style="background: ${playlist.color};">
            <div class="playlist-hero__overlay"></div>
            <div class="playlist-hero__content">
                <div class="playlist-hero__cover" style="background: ${playlist.color};">
                    <svg width="72" height="72" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                        <path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>
                    </svg>
                </div>
                <div class="playlist-hero__info">
                    <span class="playlist-hero__type">Pleylist</span>
                    <h1 class="playlist-hero__title">${playlist.title}</h1>
                    <p class="playlist-hero__creator">${USER.name || 'Men'}</p>
                    <div class="playlist-hero__meta">
                        <span>${tracks.length} ta trek</span>
                        <span>•</span>
                        <span>${Math.floor(totalDuration / 60)} daqiqa</span>
                    </div>
                    <div class="playlist-hero__actions">
                        <button class="playlist-action-btn playlist-action-btn--primary" onclick="playPlaylist(${playlist.id})">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                                <polygon points="5 3 19 12 5 21 5 3"/>
                            </svg>
                            Ijro etish
                        </button>
                        <button class="playlist-action-btn" onclick="editPlaylist(${playlist.id})">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                            </svg>
                            Tahrirlash
                        </button>
                        <button class="playlist-action-btn">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>
                                <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/>
                                <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>
                            </svg>
                            Ulashish
                        </button>
                        <button class="playlist-action-btn" onclick="deletePlaylist(${playlist.id})">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                            </svg>
                        </button>
                    </div>
                </div>
            </div>
        </div>

        <!-- Tracks -->
        <section class="section">
            <div class="section__header">
                <h2 class="section__title">Treyklar</h2>
                <button class="section__link" onclick="openAddTracksToPlaylist(${playlist.id})">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
                    </svg>
                    Trek qo'shish
                </button>
            </div>
            ${tracks.length ? `
                <div class="track-list">${tracks.map((t, i) => renderTrackItem(t, i)).join('')}</div>
            ` : renderEmptyState('playlists', 'Trek qo\'shish', `openAddTracksToPlaylist(${playlist.id})`)}
        </section>

        <!-- Playlist Stats -->
        <section class="section">
            <div class="section__header">
                <h2 class="section__title">Statistika</h2>
            </div>
            <div class="playlist-stats-grid">
                <div class="playlist-stat-item">
                    <div class="playlist-stat-icon" style="background: var(--gradient-gold);">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                            <polygon points="5 3 19 12 5 21 5 3"/>
                        </svg>
                    </div>
                    <div class="playlist-stat-info">
                        <strong>${formatNumber(totalPlays)}</strong>
                        <span>Jami tinglashlar</span>
                    </div>
                </div>
                <div class="playlist-stat-item">
                    <div class="playlist-stat-icon" style="background: var(--gradient-pink);">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
                        </svg>
                    </div>
                    <div class="playlist-stat-info">
                        <strong>${totalLikes}</strong>
                        <span>Yoqtirilgan treklar</span>
                    </div>
                </div>
                <div class="playlist-stat-item">
                    <div class="playlist-stat-icon" style="background: var(--gradient-blue);">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                            <circle cx="12" cy="12" r="10"/>
                        </svg>
                    </div>
                    <div class="playlist-stat-info">
                        <strong>${tracks.length}</strong>
                        <span>Treyklar</span>
                    </div>
                </div>
                <div class="playlist-stat-item">
                    <div class="playlist-stat-icon" style="background: var(--gradient-purple);">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <circle cx="12" cy="12" r="10"/>
                            <polyline points="12 6 12 12 16 14"/>
                        </svg>
                    </div>
                    <div class="playlist-stat-info">
                        <strong>${Math.floor(totalDuration / 60)}</strong>
                        <span>Daqiqa</span>
                    </div>
                </div>
            </div>
        </section>

        <!-- Recommended Playlists -->
        ${MY_PLAYLISTS.filter(p => p.id !== playlist.id).length ? `
            <section class="section">
                <div class="section__header">
                    <h2 class="section__title">Boshqa Pleylistlar</h2>
                    <a class="section__link" onclick="navigateTo('library')">Barchasi</a>
                </div>
                <div class="playlist-grid">
                    ${MY_PLAYLISTS.filter(p => p.id !== playlist.id).slice(0, 4).map(p => renderPlaylistCard(p)).join('')}
                </div>
            </section>
        ` : ''}
    `;
}

function playPlaylist(playlistId) {
    const playlist = MY_PLAYLISTS.find(p => p.id === playlistId);
    if (playlist) {
        const tracks = playlist.tracks.map(tid => ALL_TRACKS.find(t => t.id === tid)).filter(Boolean);
        if (tracks.length) {
            queue = tracks;
            playTrack(tracks[0].id);
        }
    }
}

function editPlaylist(playlistId) {
    alert('Playlist tahrirlash funksiyasi');
}

function deletePlaylist(playlistId) {
    if (confirm('Playlistni o\'chirmoqchimisiz?')) {
        const index = MY_PLAYLISTS.findIndex(p => p.id === playlistId);
        if (index > -1) {
            MY_PLAYLISTS.splice(index, 1);
            navigateTo('library');
        }
    }
}

function openAddTracksToPlaylist(playlistId) {
    alert('Trek qo\'shish funksiyasi');
}


// ===== TRACK DETAIL PAGE =====
function renderTrackPage(id) {
    const track = ALL_TRACKS.find(t => t.id === parseInt(id));
    if (!track) return navigateTo('home');

    const artist = ARTISTS.find(a => a.id === track.artistId);
    const album = ALBUMS.find(a => a.id === track.albumId);
    const relatedTracks = ALL_TRACKS.filter(t => t.artistId === track.artistId && t.id !== track.id).slice(0, 5);
    const similarTracks = ALL_TRACKS.filter(t => t.genre === track.genre && t.id !== track.id).slice(0, 5);
    const lyrics = LYRICS[track.id];

    mainContent.innerHTML = `
        <button class="back-btn" onclick="history.back()">← Orqaga</button>
        
        <!-- Track Header -->
        <div class="track-detail-header">
            <div class="track-detail-header__cover" style="background: ${track.cover};">
                <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/>
                </svg>
                <button class="track-detail-header__play" onclick="playTrack(${track.id})">
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor">
                        <polygon points="5 3 19 12 5 21 5 3"/>
                    </svg>
                </button>
            </div>
            
            <div class="track-detail-header__info">
                <h1 class="track-detail-header__title">${track.title}</h1>
                <p class="track-detail-header__artist" onclick="navigateTo('artist', {id: ${track.artistId}})">${track.artist}</p>
                <p class="track-detail-header__album" onclick="navigateTo('album', {id: ${track.albumId}})">${track.album} • ${new Date(track.uploadDate).getFullYear()}</p>
                
                <div class="track-detail-header__stats">
                    <div class="track-stat">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                            <polygon points="5 3 19 12 5 21 5 3"/>
                        </svg>
                        <span>${formatNumber(track.plays)} tinglash</span>
                    </div>
                    <div class="track-stat">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
                        </svg>
                        <span>${formatNumber(track.likeCount)}</span>
                    </div>
                    <div class="track-stat">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                            <circle cx="12" cy="12" r="10"/>
                        </svg>
                        <span>${track.duration}</span>
                    </div>
                    <div class="track-stat">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                            <line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/>
                            <line x1="3" y1="10" x2="21" y2="10"/>
                        </svg>
                        <span>${new Date(track.uploadDate).toLocaleDateString('uz-UZ')}</span>
                    </div>
                </div>
                
                <div class="track-detail-header__actions">
                    <button class="track-action-btn track-action-btn--primary" onclick="playTrack(${track.id})">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                            <polygon points="5 3 19 12 5 21 5 3"/>
                        </svg>
                        Tinglash
                    </button>
                    <button class="track-action-btn ${track.liked ? 'track-action-btn--liked' : ''}" onclick="toggleLike(${track.id})">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
                        </svg>
                    </button>
                    <button class="track-action-btn" onclick="openAddToPlaylist()">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
                        </svg>
                    </button>
                    <button class="track-action-btn" onclick="shareTrack()">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>
                            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/>
                            <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>
                        </svg>
                    </button>
                    <button class="track-action-btn" onclick="downloadTrack(${track.id})">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                            <polyline points="7 10 12 15 17 10"/>
                            <line x1="12" y1="15" x2="12" y2="3"/>
                        </svg>
                    </button>
                    <button class="track-action-btn" onclick="openContextMenu(event, ${track.id})">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>
                        </svg>
                    </button>
                </div>
            </div>
        </div>
        
        <!-- Tabs -->
        <div class="track-detail-tabs">
            <button class="track-detail-tab active" onclick="switchTrackTab('lyrics')">Qo'shiq Matni</button>
            <button class="track-detail-tab" onclick="switchTrackTab('related')">Shunga O'xshash</button>
            <button class="track-detail-tab" onclick="switchTrackTab('comments')">Izohlar</button>
        </div>
        
        <!-- Tab Content -->
        <div class="track-detail-content" id="trackDetailContent">
            <!-- Lyrics Tab -->
            <div class="track-tab-panel active" id="lyricsTab">
                ${lyrics ? `
                    <div class="lyrics-container">
                        ${lyrics.lines.map(line => `<p class="lyrics-line">${line.text}</p>`).join('')}
                    </div>
                ` : `
                    <div class="empty-state">
                        <div class="empty-state__icon">
                            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
                            </svg>
                        </div>
                        <h3 class="empty-state__title">Qo'shiq matni topilmadi</h3>
                        <p>Bu qo'shiq uchun hali matn qo'shilmagan</p>
                    </div>
                `}
            </div>
            
            <!-- Related Tracks Tab -->
            <div class="track-tab-panel" id="relatedTab">
                ${relatedTracks.length ? `
                    <section class="section">
                        <h2 class="section__title">${artist?.name} - Boshqa Qo'shiqlar</h2>
                        <div class="track-list">${relatedTracks.map((t, i) => renderTrackItem(t, i)).join('')}</div>
                    </section>
                ` : ''}
                
                ${similarTracks.length ? `
                    <section class="section">
                        <h2 class="section__title">O'xshash Treyklar</h2>
                        <div class="track-list">${similarTracks.map((t, i) => renderTrackItem(t, i)).join('')}</div>
                    </section>
                ` : ''}
            </div>
            
            <!-- Comments Tab -->
            <div class="track-tab-panel" id="commentsTab">
                <div class="comments-section">
                    ${USER.isLoggedIn ? `
                        <div class="comment-form">
                            <div class="comment-form__avatar">${USER.avatar}</div>
                            <div class="comment-form__input-wrap">
                                <textarea placeholder="Fikringizni qoldiring..." id="commentInput"></textarea>
                                <button class="comment-form__submit" onclick="addComment()">Yuborish</button>
                            </div>
                        </div>
                    ` : `
                        <div class="comment-login">
                            <p>Izoh qoldirish uchun <button onclick="openModal('loginModal')" class="link-btn">kirish</button> kerak</p>
                        </div>
                    `}
                    
                    <div class="comments-list">
                        <div class="comment-item">
                            <div class="comment-item__avatar" style="background: linear-gradient(135deg, #ec4899 0%, #be185d 100%);">AS</div>
                            <div class="comment-item__content">
                                <div class="comment-item__header">
                                    <span class="comment-item__author">Aziz Sh.</span>
                                    <span class="comment-item__time">2 soat oldin</span>
                                </div>
                                <p class="comment-item__text">Zo'r qo'shiq! Har kuni tinglayman 🔥</p>
                                <div class="comment-item__actions">
                                    <button><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg> 45</button>
                                    <button>Javob berish</button>
                                </div>
                            </div>
                        </div>
                        
                        <div class="comment-item">
                            <div class="comment-item__avatar" style="background: linear-gradient(135deg, #3b82f6 0%, #1e40af 100%);">DN</div>
                            <div class="comment-item__content">
                                <div class="comment-item__header">
                                    <span class="comment-item__author">Dilnoza N.</span>
                                    <span class="comment-item__time">5 soat oldin</span>
                                </div>
                                <p class="comment-item__text">Ajoyib! So'zlar juda ta'sirli</p>
                                <div class="comment-item__actions">
                                    <button><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg> 23</button>
                                    <button>Javob berish</button>
                                </div>
                            </div>
                        </div>
                        
                        <div class="comment-item">
                            <div class="comment-item__avatar" style="background: linear-gradient(135deg, #10b981 0%, #059669 100%);">FM</div>
                            <div class="comment-item__content">
                                <div class="comment-item__header">
                                    <span class="comment-item__author">Farkhod M.</span>
                                    <span class="comment-item__time">1 kun oldin</span>
                                </div>
                                <p class="comment-item__text">2024-ning eng yaxshi qo'shig'i!</p>
                                <div class="comment-item__actions">
                                    <button><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg> 89</button>
                                    <button>Javob berish</button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;
}

function switchTrackTab(tabName) {
    document.querySelectorAll('.track-detail-tab').forEach((tab, i) => {
        const isActive = ['lyrics', 'related', 'comments'].indexOf(tabName) === i;
        tab.classList.toggle('active', isActive);
    });

    document.querySelectorAll('.track-tab-panel').forEach((panel, i) => {
        const isActive = ['lyrics', 'related', 'comments'].indexOf(tabName) === i;
        panel.classList.toggle('active', isActive);
    });
}

function addComment() {
    const input = document.getElementById('commentInput');
    if (input && input.value.trim()) {
        alert('Izoh qo\'shildi: ' + input.value);
        input.value = '';
    }
}


// ===== PLAYER =====
function playTrack(id) {
    const track = ALL_TRACKS.find(t => t.id === id);
    if (track) {
        currentTrack = track;
        isPlaying = true;
        progress = 0;
        addToHistory(track);
        updatePlayerUI();
        renderPage(currentPage);
    }
}

function togglePlay() {
    if (!currentTrack) { playTrack(ALL_TRACKS[0].id); return; }
    isPlaying = !isPlaying;
    updatePlayerUI();
}

function nextTrack() {
    const idx = queue.findIndex(t => t.id === currentTrack?.id);
    const next = isShuffle ? queue[Math.floor(Math.random() * queue.length)] : queue[(idx + 1) % queue.length];
    playTrack(next.id);
}

function prevTrack() {
    const idx = queue.findIndex(t => t.id === currentTrack?.id);
    const prev = queue[idx === 0 ? queue.length - 1 : idx - 1];
    playTrack(prev.id);
}

function toggleShuffle() {
    isShuffle = !isShuffle;
    document.getElementById('shuffleBtn')?.classList.toggle('active', isShuffle);
    document.getElementById('fullShuffleBtn')?.classList.toggle('active', isShuffle);
}

function toggleRepeat() {
    isRepeat = !isRepeat;
    document.getElementById('repeatBtn')?.classList.toggle('active', isRepeat);
    document.getElementById('fullRepeatBtn')?.classList.toggle('active', isRepeat);
}

function toggleMute() {
    isMuted = !isMuted;
    document.getElementById('volumeFill').style.width = isMuted ? '0%' : `${volume}%`;
}

function toggleLike(id, e) {
    e?.stopPropagation();
    const track = ALL_TRACKS.find(t => t.id === id);
    if (track) { track.liked = !track.liked; renderPage(currentPage); updatePlayerUI(); }
}

function toggleCurrentLike() {
    if (currentTrack) toggleLike(currentTrack.id);
}

function updatePlayerUI() {
    if (!currentTrack) return;
    ['playerTitle', 'fullPlayerTitle'].forEach(id => { const el = document.getElementById(id); if (el) el.textContent = currentTrack.title; });
    ['playerArtist', 'fullPlayerArtist'].forEach(id => { const el = document.getElementById(id); if (el) el.textContent = currentTrack.artist; });
    ['playerCover', 'fullPlayerCover'].forEach(id => { const el = document.getElementById(id); if (el) el.style.background = currentTrack.cover; });
    ['totalTime', 'fullTotalTime'].forEach(id => { const el = document.getElementById(id); if (el) el.textContent = currentTrack.duration; });

    ['playIcon', 'fullPlayIcon'].forEach(id => { const el = document.getElementById(id); if (el) el.style.display = isPlaying ? 'none' : 'block'; });
    ['pauseIcon', 'fullPauseIcon'].forEach(id => { const el = document.getElementById(id); if (el) el.style.display = isPlaying ? 'block' : 'none'; });

    ['playerLike', 'fullLikeBtn'].forEach(id => { const el = document.getElementById(id); if (el) el.classList.toggle('liked', currentTrack.liked); });
}

function openFullPlayer() { document.getElementById('fullPlayer')?.classList.add('open'); document.body.style.overflow = 'hidden'; }
function closeFullPlayer() { document.getElementById('fullPlayer')?.classList.remove('open'); document.body.style.overflow = ''; }
function toggleQueue() { document.getElementById('queuePanel')?.classList.toggle('open'); updateQueueUI(); }

function updateQueueUI() {
    const current = document.getElementById('queueCurrentTrack');
    const list = document.getElementById('queueList');
    if (current && currentTrack) {
        current.innerHTML = `<div style="width:40px;height:40px;border-radius:6px;background:${currentTrack.cover};"></div><div style="flex:1;"><div style="font-weight:600;color:var(--color-accent);">${currentTrack.title}</div><div style="font-size:0.75rem;color:var(--color-text-muted);">${currentTrack.artist}</div></div>`;
    }
    if (list) {
        const idx = queue.findIndex(t => t.id === currentTrack?.id);
        const next = queue.slice(idx + 1, idx + 10);
        list.innerHTML = next.length ? next.map(t => `<div class="queue-panel__track" onclick="playTrack(${t.id})"><div style="width:40px;height:40px;border-radius:6px;background:${t.cover};"></div><div style="flex:1;"><div style="font-weight:600;color:var(--color-text-primary);">${t.title}</div><div style="font-size:0.75rem;color:var(--color-text-muted);">${t.artist}</div></div></div>`).join('') : '<p style="color:var(--color-text-muted);text-align:center;padding:1rem;">Navbatda trek yo\'q</p>';
    }
}

function toggleLyrics() {
    showLyrics = !showLyrics;
    const lyricsEl = document.getElementById('fullPlayerLyrics');
    const lyricsBtn = document.getElementById('lyricsBtn');

    if (!lyricsEl || !currentTrack) return;

    lyricsEl.classList.toggle('show', showLyrics);
    lyricsBtn?.classList.toggle('active', showLyrics);

    if (showLyrics) {
        const lyrics = LYRICS[currentTrack.id];
        if (lyrics) {
            lyricsEl.innerHTML = `
                <div class="lyrics-header">
                    <h3>Qo'shiq Matni</h3>
                    <p>${currentTrack.title} - ${currentTrack.artist}</p>
                </div>
                <div class="lyrics-content">
                    ${lyrics.lines.map((line, i) => `<p class="lyrics-line ${i === 0 ? 'active' : ''}">${line.text}</p>`).join('')}
                </div>
            `;
        } else {
            lyricsEl.innerHTML = `
                <div class="lyrics-empty">
                    <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                        <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/>
                        <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
                        <line x1="12" y1="19" x2="12" y2="23"/>
                        <line x1="8" y1="23" x2="16" y2="23"/>
                    </svg>
                    <h3>Qo'shiq matni topilmadi</h3>
                    <p>Bu qo'shiq uchun hali matn qo'shilmagan</p>
                </div>
            `;
        }
    } else {
        lyricsEl.innerHTML = '';
    }
}


function addToHistory(track) {
    USER.recentlyPlayed = USER.recentlyPlayed || [];
    USER.recentlyPlayed = [track, ...USER.recentlyPlayed.filter(t => t.id !== track.id)].slice(0, 20);
}

function playArtist(id) {
    const tracks = ALL_TRACKS.filter(t => t.artistId === id);
    if (tracks.length) { queue = tracks; playTrack(tracks[0].id); }
}

function playAlbum(id) {
    const album = ALBUMS.find(a => a.id === id);
    if (album) {
        const tracks = album.tracks.map(tid => ALL_TRACKS.find(t => t.id === tid)).filter(Boolean);
        if (tracks.length) { queue = tracks; playTrack(tracks[0].id); }
    }
}

// ===== SEARCH =====
function openSearchOverlay() { document.getElementById('searchOverlay')?.classList.add('open'); document.getElementById('searchOverlayInput')?.focus(); }
function closeSearchOverlay() { document.getElementById('searchOverlay')?.classList.remove('open'); }

function handleLiveSearch(query) {
    searchQuery = query;
    const results = document.getElementById('searchResults');
    if (!results) return;
    if (!query.trim()) {
        results.innerHTML = `<div class="search-overlay__section"><h3>Tez Havolalar</h3><div class="search-overlay__tags"><button onclick="handleLiveSearch('Pop')">Pop</button><button onclick="handleLiveSearch('Hip-Hop')">Hip-Hop</button><button onclick="handleLiveSearch('Maqom')">Maqom</button><button onclick="handleLiveSearch('Retro')">Retro</button></div></div>`;
        return;
    }
    const tracks = ALL_TRACKS.filter(t => t.title.toLowerCase().includes(query.toLowerCase()) || t.artist.toLowerCase().includes(query.toLowerCase()));
    const artists = ARTISTS.filter(a => a.name.toLowerCase().includes(query.toLowerCase()));
    results.innerHTML = `
        ${artists.length ? `<div class="search-overlay__section"><h3>Artistlar</h3><div class="artist-grid">${artists.slice(0, 4).map(a => renderArtistCard(a)).join('')}</div></div>` : ''}
        ${tracks.length ? `<div class="search-overlay__section"><h3>Qo'shiqlar</h3><div class="track-list">${tracks.slice(0, 5).map((t, i) => renderTrackItem(t, i)).join('')}</div></div>` : ''}
        ${!tracks.length && !artists.length ? '<div class="empty-state"><h3 class="empty-state__title">Hech narsa topilmadi</h3></div>' : ''}
    `;
}

function filterByGenre(genre) {
    closeSearchOverlay();
    const tracks = ALL_TRACKS.filter(t => t.genre === genre);
    mainContent.innerHTML = `<h1 class="page-title">${genre}</h1><div class="track-list">${tracks.map((t, i) => renderTrackItem(t, i)).join('')}</div>`;
}

// ===== CONTEXT MENU =====
function openContextMenu(e, trackId) {
    e.stopPropagation();
    contextTrack = ALL_TRACKS.find(t => t.id === trackId);
    const menu = document.getElementById('contextMenu');
    if (menu) { menu.classList.add('open'); menu.style.left = `${Math.min(e.clientX, window.innerWidth - 220)}px`; menu.style.top = `${Math.min(e.clientY, window.innerHeight - 300)}px`; }
}

function closeContextMenu() { document.getElementById('contextMenu')?.classList.remove('open'); }

function addToQueue() { if (contextTrack) { queue.push(contextTrack); closeContextMenu(); } }
function goToArtist() { if (contextTrack) { closeContextMenu(); navigateTo('artist', { id: contextTrack.artistId }); } }
function goToAlbum() { if (contextTrack) { closeContextMenu(); navigateTo('album', { id: contextTrack.albumId }); } }
function shareTrack() { if (contextTrack) alert(`Ulashish: ${contextTrack.title}`); closeContextMenu(); }
function downloadTrack(id, e) { e?.stopPropagation(); const t = ALL_TRACKS.find(t => t.id === id); if (t) alert(`Yuklab olish: ${t.title}`); }
function openAddToPlaylist() { closeContextMenu(); renderPlaylistSelection(); openModal('addToPlaylistModal'); }

function renderPlaylistSelection() {
    const list = document.getElementById('playlistSelectList');
    if (!list) return;

    list.innerHTML = MY_PLAYLISTS.map(p => `
        <div class="playlist-select-item" onclick="addTrackToExistingPlaylist(${p.id})">
            <div class="playlist-select-item__cover" style="background: ${p.color}">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>
                </svg>
            </div>
            <div class="playlist-select-item__info">
                <div class="playlist-select-item__title">${p.title}</div>
                <div class="playlist-select-item__count">${p.count} ta trek</div>
            </div>
        </div>
    `).join('');
}

function addTrackToExistingPlaylist(playlistId) {
    if (contextTrack) {
        const playlist = MY_PLAYLISTS.find(p => p.id === playlistId);
        if (playlist) {
            if (!playlist.tracks.includes(contextTrack.id)) {
                playlist.tracks.push(contextTrack.id);
                playlist.count++;
                toast.success(`"${contextTrack.title}" pleylistga qo'shildi!`);
            } else {
                toast.info("Bu trek pleylistda allaqachon bor.");
            }
        }
    }
    closeModal('addToPlaylistModal');
}

// ===== MODALS =====
function openModal(id) {
    const el = document.getElementById(id);
    if (!el) return;

    el.classList.add('active');
    el.classList.add('open');

    // Specific logic for certain modals
    if (id === 'addToPlaylistModal' || id === 'newAddToPlaylistModal') {
        renderPlaylistSelection();
    }
}

function closeModal(id) {
    const el = document.getElementById(id);
    if (el) {
        el.classList.remove('active');
        el.classList.remove('open');
    }
}

function switchAuthTab(mode) {
    authMode = mode;

    // Select all tabs and remove active class
    const tabs = document.querySelectorAll('.auth-form__tab');
    tabs.forEach(tab => tab.classList.remove('active'));

    // Add active class to corresponding tab
    if (mode === 'login') {
        document.getElementById('tabLogin')?.classList.add('active');
        document.getElementById('nameField').style.display = 'none';
        document.getElementById('authTitle').textContent = 'Kirish';
        document.getElementById('authSubmit').textContent = 'Kirish';
    } else {
        document.getElementById('tabRegister')?.classList.add('active');
        document.getElementById('nameField').style.display = 'block';
        document.getElementById('authTitle').textContent = "Ro'yxatdan o'tish";
        document.getElementById('authSubmit').textContent = "Ro'yxatdan o'tish";
    }
}

function handleAuth(e) {
    e.preventDefault();
    const email = document.getElementById('authEmail').value;
    const name = document.getElementById('authName')?.value || email.split('@')[0];
    USER.isLoggedIn = true;
    USER.name = name;
    USER.email = email;
    USER.avatar = name.substring(0, 2).toUpperCase();
    updateProfileUI();
    closeModal('loginModal');
    renderPage(currentPage);
}

function handleLogout() {
    USER.isLoggedIn = false;
    USER.name = '';
    USER.email = '';
    updateProfileUI();
    renderPage(currentPage);
}

function handleProfileClick() {
    if (USER.isLoggedIn) navigateTo('settings');
    else openModal('loginModal');
}

function updateProfileUI() {
    const name = document.getElementById('headerProfileName');
    const avatar = document.getElementById('headerProfileAvatar');
    if (name) name.textContent = USER.isLoggedIn ? USER.name.split(' ')[0] : 'Kirish';
    if (avatar) avatar.innerHTML = USER.isLoggedIn ? USER.avatar : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>';
}

// Consolidated with handleNewCreatePlaylist below

// ===== EQ =====
function renderEqPresets() {
    const el = document.getElementById('eqPresets');
    if (el) el.innerHTML = EQ_PRESETS.map(p => `<button class="eq-preset ${p.id === currentEqPreset ? 'active' : ''}" onclick="setEqPreset(${p.id})">${p.name}</button>`).join('');
}

function setEqPreset(id) {
    currentEqPreset = id;
    renderEqPresets();
}

function renderAudioQuality() {
    const el = document.getElementById('audioQualityOptions');
    if (el) el.innerHTML = AUDIO_QUALITY.map(q => `<div class="eq-quality__option ${q.id === currentAudioQuality ? 'active' : ''}" onclick="setAudioQuality('${q.id}')"><div class="eq-quality__option-info"><h4>${q.name}</h4><p>${q.description}</p></div><span class="eq-quality__option-badge">${q.bitrate}</span></div>`).join('');
}

function setAudioQuality(id) {
    currentAudioQuality = id;
    renderAudioQuality();
}

// ===== UTILS =====
function formatNumber(num) {
    if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
    if (num >= 1000) return (num / 1000).toFixed(0) + 'K';
    return num.toString();
}

function loadUserState() {
    updateProfileUI();
    renderEqPresets();
    renderAudioQuality();
}

// ===== EVENTS =====
function setupEventListeners() {
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.context-menu') && !e.target.closest('.track-item__menu')) closeContextMenu();
    });

    document.addEventListener('keydown', (e) => {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
        if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
        if (e.code === 'ArrowRight') nextTrack();
        if (e.code === 'ArrowLeft') prevTrack();
        if (e.code === 'Escape') { closeFullPlayer(); closeSearchOverlay(); closeContextMenu(); }
    });

    const progressBar = document.getElementById('progressBar');
    if (progressBar) {
        progressBar.addEventListener('click', (e) => {
            const rect = progressBar.getBoundingClientRect();
            progress = ((e.clientX - rect.left) / rect.width) * 100;
            updateProgress();
        });
    }

    const volumeBar = document.getElementById('volumeBar');
    if (volumeBar) {
        volumeBar.addEventListener('click', (e) => {
            const rect = volumeBar.getBoundingClientRect();
            volume = ((e.clientX - rect.left) / rect.width) * 100;
            document.getElementById('volumeFill').style.width = `${volume}%`;
            isMuted = false;
        });
    }
}

function updateProgress() {
    ['progressFill', 'fullProgressFill'].forEach(id => { const el = document.getElementById(id); if (el) el.style.width = `${progress}%`; });
    document.getElementById('progressThumb').style.left = `${progress}%`;
    if (currentTrack) {
        const sec = (progress / 100) * currentTrack.durationSec;
        const time = `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
        ['currentTime', 'fullCurrentTime'].forEach(id => { const el = document.getElementById(id); if (el) el.textContent = time; });
    }
}

// ===== PROGRESS SIM =====
setInterval(() => {
    if (isPlaying && currentTrack) {
        progress += (100 / currentTrack.durationSec);
        if (progress >= 100) { progress = 0; if (isRepeat) playTrack(currentTrack.id); else nextTrack(); return; }
        updateProgress();
    }
}, 1000);

// ===== LOADING SKELETONS =====
function renderTrackSkeleton(count = 5) {
    return Array(count).fill(0).map(() => `
        <div class="skeleton-track">
            <div class="skeleton skeleton-track__index"></div>
            <div class="skeleton skeleton-track__cover"></div>
            <div class="skeleton-track__info">
                <div class="skeleton skeleton-track__title"></div>
                <div class="skeleton skeleton-track__artist"></div>
            </div>
            <div class="skeleton skeleton-track__duration"></div>
        </div>
    `).join('');
}

function renderCardSkeleton(count = 4) {
    return Array(count).fill(0).map(() => `
        <div class="skeleton skeleton-card"></div>
    `).join('');
}

function renderArtistSkeleton(count = 4) {
    return Array(count).fill(0).map(() => `
        <div class="skeleton-artist">
            <div class="skeleton skeleton-artist__avatar"></div>
            <div class="skeleton skeleton-artist__name"></div>
            <div class="skeleton skeleton-artist__role"></div>
        </div>
    `).join('');
}

function showLoading(type = 'tracks', count = 5) {
    const skeletons = {
        tracks: renderTrackSkeleton(count),
        cards: renderCardSkeleton(count),
        artists: renderArtistSkeleton(count)
    };
    mainContent.innerHTML = `<div class="loading-container">${skeletons[type] || skeletons.tracks}</div>`;
}


// ===== EMPTY STATES =====
function renderEmptyState(type, actionText, actionFunc) {
    const states = {
        favorites: {
            icon: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>',
            title: 'Sevimlilar bo\'sh',
            desc: 'Yoqtirgan qo\'shiqlaringiz shu yerda ko\'rinadi'
        },
        playlists: {
            icon: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/><path d="M15 3v18"/>',
            title: 'Pleylistlar yo\'q',
            desc: 'O\'zingizning pleylistingizni yarating va sevimli qo\'shiqlaringizni qo\'shing'
        },
        history: {
            icon: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
            title: 'Tarix bo\'sh',
            desc: 'Tinglag an qo\'shiqlaringiz shu yerda saqlanadi'
        },
        search: {
            icon: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
            title: 'Natija topilmadi',
            desc: 'Boshqa so\'z bilan qidirib ko\'ring'
        }
    };

    const state = states[type] || states.search;

    return `
        <div class="empty-state">
            <div class="empty-state__icon">
                <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    ${state.icon}
                </svg>
            </div>
            <h2 class="empty-state__title">${state.title}</h2>
            <p class="empty-state__desc">${state.desc}</p>
            ${actionText ? `<button class="empty-state__action" onclick="${actionFunc}">${actionText}</button>` : ''}
        </div>
    `;
}


// ===== TOAST LOGIC =====
const toast = {
    container: null,
    init() {
        if (!document.querySelector('.toast-container')) {
            this.container = document.createElement('div');
            this.container.className = 'toast-container';
            document.body.appendChild(this.container);
        } else {
            this.container = document.querySelector('.toast-container');
        }
    },
    show(message, type = 'info', duration = 3000) {
        this.init();
        const t = document.createElement('div');
        t.className = `toast toast--${type}`;

        const icons = {
            success: '✅',
            error: '❌',
            info: 'ℹ️',
            warning: '⚠️'
        };

        t.innerHTML = `
            <div class="toast__icon">${icons[type]}</div>
            <div class="toast__content">${message}</div>
            <div class="toast__close" onclick="this.parentElement.remove()">✕</div>
        `;

        this.container.appendChild(t);

        setTimeout(() => {
            t.classList.add('out');
            setTimeout(() => t.remove(), 300);
        }, duration);
    },
    success(msg) { this.show(msg, 'success'); },
    error(msg) { this.show(msg, 'error'); },
    info(msg) { this.show(msg, 'info'); },
    warning(msg) { this.show(msg, 'warning'); }
};

// Consolidated Handlers
function handleNewCreatePlaylist(event) {
    event.preventDefault();
    const name = document.getElementById('newPlaylistName').value;
    const desc = document.getElementById('newPlaylistDesc').value;
    const isPrivate = document.getElementById('playlistPrivate')?.checked || false;

    const newPlaylist = {
        id: Date.now(),
        title: name,
        description: desc,
        isPrivate: isPrivate,
        count: 0,
        tracks: [],
        color: `linear-gradient(135deg, ${getRandomColor()} 0%, ${getRandomColor()} 100%)`
    };

    MY_PLAYLISTS.push(newPlaylist);
    closeModal('createPlaylistModal');
    toast.success(`"${name}" pleylisti yaratildi!`);
    renderSidebarPlaylists();
    if (currentPage === 'library') renderLibraryPage();
}

function shareVia(platform) {
    const platforms = {
        telegram: 'Telegram',
        facebook: 'Facebook',
        twitter: 'Twitter',
        copy: 'Havola'
    };

    if (platform === 'copy') {
        toast.info('Havola nusxalandi!');
    } else {
        toast.success(`${platforms[platform]} orqali ulashildi!`);
    }
    closeModal('shareModal');
}

function getRandomColor() {
    const colors = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899'];
    return colors[Math.floor(Math.random() * colors.length)];
}

function handleFullSearch(query) {
    if (!query) return;
    closeSearchOverlay();
    navigateTo('search', { query: query });
}




