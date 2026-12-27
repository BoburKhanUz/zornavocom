// ========================================
// SADO Music Platform - Complete Data
// ========================================

// ========== TRACKS ==========
const ALL_TRACKS = [
    { id: 1, title: "Ona", artist: "Konsta", artistId: 3, album: "Odamlar Nima Deydi", albumId: 1, duration: "3:42", durationSec: 222, cover: "linear-gradient(135deg, #57534e 0%, #1c1917 100%)", genre: "Hip-Hop", liked: false, plays: 2450000, uploadDate: "2024-01-10", likeCount: 45200, dislikeCount: 320 },
    { id: 2, title: "Yomg'ir", artist: "Shohruhxon", artistId: 1, album: "Yomg'ir", albumId: 2, duration: "3:15", durationSec: 195, cover: "linear-gradient(135deg, #1d4ed8 0%, #0f172a 100%)", genre: "Pop", liked: true, plays: 5800000, uploadDate: "2023-12-15", likeCount: 120500, dislikeCount: 890 },
    { id: 3, title: "Malikam", artist: "Tohir Sodiqov", artistId: 5, album: "Bolalar", albumId: 3, duration: "4:05", durationSec: 245, cover: "linear-gradient(135deg, #6366f1 0%, #4c1d95 100%)", genre: "Retro", liked: false, plays: 8900000, uploadDate: "2023-11-20", likeCount: 234000, dislikeCount: 1200 },
    { id: 4, title: "Boringga Shukr", artist: "Munisa Rizayeva", artistId: 6, album: "Single", albumId: 4, duration: "3:30", durationSec: 210, cover: "linear-gradient(135deg, #db2777 0%, #881337 100%)", genre: "Pop", liked: true, plays: 3200000, uploadDate: "2024-01-05", likeCount: 89000, dislikeCount: 450 },
    { id: 5, title: "Qora Atirgullar", artist: "Yulduz Usmonova", artistId: 2, album: "Xitlar", albumId: 5, duration: "4:12", durationSec: 252, cover: "linear-gradient(135deg, #dc2626 0%, #450a0a 100%)", genre: "Estrada", liked: false, plays: 12500000, uploadDate: "2023-10-01", likeCount: 456000, dislikeCount: 2100 },
    { id: 6, title: "Majnun", artist: "Shohjahon Jo'rayev", artistId: 7, album: "Klassika", albumId: 6, duration: "5:10", durationSec: 310, cover: "linear-gradient(135deg, #059669 0%, #064e3b 100%)", genre: "Maqom", liked: false, plays: 7800000, uploadDate: "2023-09-15", likeCount: 345000, dislikeCount: 890 },
    { id: 7, title: "Kelibdi", artist: "Tohir Sodiqov", artistId: 5, album: "Bolalar", albumId: 3, duration: "3:55", durationSec: 235, cover: "linear-gradient(135deg, #d97706 0%, #78350f 100%)", genre: "Retro", liked: true, plays: 6700000, uploadDate: "2023-08-20", likeCount: 234500, dislikeCount: 780 },
    { id: 8, title: "Unutmoq", artist: "Rayhon", artistId: 4, album: "Single", albumId: 7, duration: "3:22", durationSec: 202, cover: "linear-gradient(135deg, #0891b2 0%, #164e63 100%)", genre: "Pop", liked: false, plays: 4500000, uploadDate: "2024-01-12", likeCount: 98000, dislikeCount: 340 },
    { id: 9, title: "Maftun", artist: "Ozoda Nursaidova", artistId: 8, album: "Muhabbat", albumId: 8, duration: "4:18", durationSec: 258, cover: "linear-gradient(135deg, #7c3aed 0%, #312e81 100%)", genre: "Pop", liked: false, plays: 3900000, uploadDate: "2023-12-28", likeCount: 87000, dislikeCount: 290 },
    { id: 10, title: "Sanam", artist: "Sherali Jo'rayev", artistId: 9, album: "Klassik", albumId: 9, duration: "5:45", durationSec: 345, cover: "linear-gradient(135deg, #ca8a04 0%, #713f12 100%)", genre: "Maqom", liked: true, plays: 9200000, uploadDate: "2023-07-10", likeCount: 412000, dislikeCount: 1500 },
    { id: 11, title: "Qizaloq", artist: "Shohruhxon", artistId: 1, album: "Yomg'ir", albumId: 2, duration: "3:48", durationSec: 228, cover: "linear-gradient(135deg, #1d4ed8 0%, #0f172a 100%)", genre: "Pop", liked: false, plays: 4100000, uploadDate: "2023-12-15", likeCount: 156000, dislikeCount: 670 },
    { id: 12, title: "Ey Do'stim", artist: "Konsta", artistId: 3, album: "Odamlar Nima Deydi", albumId: 1, duration: "4:02", durationSec: 242, cover: "linear-gradient(135deg, #57534e 0%, #1c1917 100%)", genre: "Hip-Hop", liked: false, plays: 1890000, uploadDate: "2024-01-10", likeCount: 67000, dislikeCount: 210 },
    { id: 13, title: "Sevgi", artist: "Rayhon", artistId: 4, album: "Sevgi", albumId: 10, duration: "3:35", durationSec: 215, cover: "linear-gradient(135deg, #ec4899 0%, #be185d 100%)", genre: "Pop", liked: true, plays: 5600000, uploadDate: "2023-11-05", likeCount: 198000, dislikeCount: 450 },
    { id: 14, title: "Ayriliq", artist: "Yulduz Usmonova", artistId: 2, album: "Xitlar", albumId: 5, duration: "4:28", durationSec: 268, cover: "linear-gradient(135deg, #dc2626 0%, #450a0a 100%)", genre: "Estrada", liked: false, plays: 8900000, uploadDate: "2023-10-01", likeCount: 367000, dislikeCount: 1800 },
    { id: 15, title: "Bahor", artist: "Munisa Rizayeva", artistId: 6, album: "Bahor", albumId: 11, duration: "3:18", durationSec: 198, cover: "linear-gradient(135deg, #10b981 0%, #059669 100%)", genre: "Pop", liked: false, plays: 2800000, uploadDate: "2024-01-08", likeCount: 76000, dislikeCount: 230 }
];

// ========== CATEGORIES / GENRES ==========
const CATEGORIES = [
    { id: 1, name: "Milliy Pop", color: "linear-gradient(135deg, #eab308 0%, #c2410c 100%)" },
    { id: 2, name: "Maqom", color: "linear-gradient(135deg, #10b981 0%, #0d9488 100%)" },
    { id: 3, name: "Hip-Hop", color: "linear-gradient(135deg, #475569 0%, #1e293b 100%)" },
    { id: 4, name: "Raqsabop", color: "linear-gradient(135deg, #ec4899 0%, #f43f5e 100%)" },
    { id: 5, name: "Retro Xitlar", color: "linear-gradient(135deg, #3b82f6 0%, #4f46e5 100%)" },
    { id: 6, name: "Jazz & Blues", color: "linear-gradient(135deg, #8b5cf6 0%, #6d28d9 100%)" },
    { id: 7, name: "To'y Bob", color: "linear-gradient(135deg, #ef4444 0%, #ea580c 100%)" },
    { id: 8, name: "Sokin Taronalar", color: "linear-gradient(135deg, #14b8a6 0%, #06b6d4 100%)" },
    { id: 9, name: "Estrada", color: "linear-gradient(135deg, #f59e0b 0%, #d97706 100%)" },
    { id: 10, name: "Rock", color: "linear-gradient(135deg, #374151 0%, #111827 100%)" }
];

// ========== COLLECTIONS ==========
const COLLECTIONS = [
    { id: 1, name: "Ertalabki Kayfiyat", description: "Kunni yaxshi boshlash uchun", color: "linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%)", trackCount: 25 },
    { id: 2, name: "Tungi Sayr", description: "Tungi haydash uchun", color: "linear-gradient(135deg, #1e3a8a 0%, #1e40af 100%)", trackCount: 32 },
    { id: 3, name: "Sport Zal", description: "Mashq qilish vaqtida", color: "linear-gradient(135deg, #dc2626 0%, #b91c1c 100%)", trackCount: 45 },
    { id: 4, name: "Romantik Kecha", description: "Ikki kishi uchun", color: "linear-gradient(135deg, #ec4899 0%, #db2777 100%)", trackCount: 28 },
    { id: 5, name: "Yoz Xitlari 2024", description: "Eng yaxshi yozgi treyklar", color: "linear-gradient(135deg, #06b6d4 0%, #0891b2 100%)", trackCount: 40 },
    { id: 6, name: "Meditatsiya", description: "Tinchlanish uchun", color: "linear-gradient(135deg, #10b981 0%, #059669 100%)", trackCount: 20 }
];

// ========== PLAYLISTS ==========
const MY_PLAYLISTS = [
    { id: 1, title: "Mening Sevimlilarim", count: 124, color: "linear-gradient(135deg, #10b981 0%, #047857 100%)", tracks: [1, 2, 3, 4, 5] },
    { id: 2, title: "Yo'l Musiqasi", count: 45, color: "linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)", tracks: [2, 7, 11, 13] },
    { id: 3, title: "Tungi Toshkent", count: 32, color: "linear-gradient(135deg, #8b5cf6 0%, #6d28d9 100%)", tracks: [1, 6, 10, 14] },
    { id: 4, title: "Sport Zal", count: 58, color: "linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)", tracks: [1, 3, 5, 12] },
    { id: 5, title: "Romantik", count: 67, color: "linear-gradient(135deg, #ec4899 0%, #be185d 100%)", tracks: [4, 8, 9, 13, 15] }
];

// ========== ARTISTS ==========
const ARTISTS = [
    { id: 1, name: "Shohruhxon", role: "San'atkor", avatar: "S", color: "linear-gradient(135deg, #3b82f6 0%, #1e40af 100%)", followers: 2500000, monthlyListeners: 890000, verified: true, bio: "O'zbekistonning eng mashhur pop san'atkorlaridan biri" },
    { id: 2, name: "Yulduz Usmonova", role: "San'atkor", avatar: "Y", color: "linear-gradient(135deg, #ec4899 0%, #be185d 100%)", followers: 3200000, monthlyListeners: 1200000, verified: true, bio: "O'zbek estrada yulduzi" },
    { id: 3, name: "Konsta", role: "Reper", avatar: "K", color: "linear-gradient(135deg, #475569 0%, #1e293b 100%)", followers: 890000, monthlyListeners: 450000, verified: true, bio: "O'zbek hip-hop san'atining yetakchisi" },
    { id: 4, name: "Rayhon", role: "San'atkor", avatar: "R", color: "linear-gradient(135deg, #8b5cf6 0%, #6d28d9 100%)", followers: 1800000, monthlyListeners: 670000, verified: true, bio: "Pop va R&B uslubida ijod qiluvchi san'atkor" },
    { id: 5, name: "Tohir Sodiqov", role: "San'atkor", avatar: "T", color: "linear-gradient(135deg, #f59e0b 0%, #d97706 100%)", followers: 4500000, monthlyListeners: 1500000, verified: true, bio: "Afsonaviy O'zbek san'atkori" },
    { id: 6, name: "Munisa Rizayeva", role: "San'atkor", avatar: "M", color: "linear-gradient(135deg, #10b981 0%, #059669 100%)", followers: 1200000, monthlyListeners: 520000, verified: true, bio: "Yangi avlod pop yulduzi" },
    { id: 7, name: "Shohjahon Jo'rayev", role: "Maqomchi", avatar: "SJ", color: "linear-gradient(135deg, #06b6d4 0%, #0891b2 100%)", followers: 2800000, monthlyListeners: 980000, verified: true, bio: "O'zbek maqom san'atining ustasi" },
    { id: 8, name: "Ozoda Nursaidova", role: "San'atkor", avatar: "O", color: "linear-gradient(135deg, #f43f5e 0%, #e11d48 100%)", followers: 950000, monthlyListeners: 380000, verified: true, bio: "Zamonaviy pop san'atkori" },
    { id: 9, name: "Sherali Jo'rayev", role: "Maqomchi", avatar: "Sh", color: "linear-gradient(135deg, #ca8a04 0%, #a16207 100%)", followers: 3800000, monthlyListeners: 1100000, verified: true, bio: "Xalq artisti, maqom ustasi" }
];

// ========== ALBUMS ==========
const ALBUMS = [
    { id: 1, title: "Odamlar Nima Deydi", artist: "Konsta", artistId: 3, year: 2024, cover: "linear-gradient(135deg, #57534e 0%, #1c1917 100%)", trackCount: 12, tracks: [1, 12] },
    { id: 2, title: "Yomg'ir", artist: "Shohruhxon", artistId: 1, year: 2023, cover: "linear-gradient(135deg, #1d4ed8 0%, #0f172a 100%)", trackCount: 10, tracks: [2, 11] },
    { id: 3, title: "Bolalar", artist: "Tohir Sodiqov", artistId: 5, year: 2023, cover: "linear-gradient(135deg, #6366f1 0%, #4c1d95 100%)", trackCount: 14, tracks: [3, 7] },
    { id: 4, title: "Single", artist: "Munisa Rizayeva", artistId: 6, year: 2024, cover: "linear-gradient(135deg, #db2777 0%, #881337 100%)", trackCount: 1, tracks: [4] },
    { id: 5, title: "Xitlar", artist: "Yulduz Usmonova", artistId: 2, year: 2023, cover: "linear-gradient(135deg, #dc2626 0%, #450a0a 100%)", trackCount: 18, tracks: [5, 14] },
    { id: 6, title: "Klassika", artist: "Shohjahon Jo'rayev", artistId: 7, year: 2023, cover: "linear-gradient(135deg, #059669 0%, #064e3b 100%)", trackCount: 8, tracks: [6] },
    { id: 7, title: "Single", artist: "Rayhon", artistId: 4, year: 2024, cover: "linear-gradient(135deg, #0891b2 0%, #164e63 100%)", trackCount: 1, tracks: [8] },
    { id: 8, title: "Muhabbat", artist: "Ozoda Nursaidova", artistId: 8, year: 2023, cover: "linear-gradient(135deg, #7c3aed 0%, #312e81 100%)", trackCount: 9, tracks: [9] },
    { id: 9, title: "Klassik", artist: "Sherali Jo'rayev", artistId: 9, year: 2023, cover: "linear-gradient(135deg, #ca8a04 0%, #713f12 100%)", trackCount: 15, tracks: [10] },
    { id: 10, title: "Sevgi", artist: "Rayhon", artistId: 4, year: 2023, cover: "linear-gradient(135deg, #ec4899 0%, #be185d 100%)", trackCount: 11, tracks: [13] },
    { id: 11, title: "Bahor", artist: "Munisa Rizayeva", artistId: 6, year: 2024, cover: "linear-gradient(135deg, #10b981 0%, #059669 100%)", trackCount: 8, tracks: [15] }
];

// ========== CHARTS ==========
const CHARTS = {
    top30: ALL_TRACKS.slice().sort((a, b) => b.plays - a.plays),
    weekly: ALL_TRACKS.slice().sort((a, b) => b.likeCount - a.likeCount).slice(0, 10),
    monthly: ALL_TRACKS.slice().sort((a, b) => b.plays - a.plays).slice(0, 10),
    yearly: ALL_TRACKS.slice().sort((a, b) => b.plays - a.plays).slice(0, 10)
};

// ========== RINGTONES ==========
const RINGTONES = [
    { id: 1, title: "Ona - Rington", artist: "Konsta", duration: "0:30", downloads: 45000 },
    { id: 2, title: "Yomg'ir - Rington", artist: "Shohruhxon", duration: "0:25", downloads: 89000 },
    { id: 3, title: "Malikam - Rington", artist: "Tohir Sodiqov", duration: "0:28", downloads: 120000 },
    { id: 4, title: "Sevgi - Rington", artist: "Rayhon", duration: "0:32", downloads: 67000 }
];

// ========== VIDEOS ==========
const VIDEOS = [
    { id: 1, title: "Ona - Official Video", artist: "Konsta", duration: "4:12", views: 5600000, cover: "linear-gradient(135deg, #57534e 0%, #1c1917 100%)" },
    { id: 2, title: "Yomg'ir - Music Video", artist: "Shohruhxon", duration: "3:45", views: 12000000, cover: "linear-gradient(135deg, #1d4ed8 0%, #0f172a 100%)" },
    { id: 3, title: "Malikam - Live", artist: "Tohir Sodiqov", duration: "5:20", views: 8900000, cover: "linear-gradient(135deg, #6366f1 0%, #4c1d95 100%)" },
    { id: 4, title: "Qora Atirgullar", artist: "Yulduz Usmonova", duration: "4:30", views: 15000000, cover: "linear-gradient(135deg, #dc2626 0%, #450a0a 100%)" }
];

// ========== USER ==========
let USER = {
    id: null,
    name: "",
    email: "",
    avatar: "",
    isPremium: false,
    isLoggedIn: false,
    language: "O'zbekcha",
    audioQuality: "HQ",
    savedTracks: [],
    savedArtists: [],
    savedAlbums: [],
    history: [],
    recentlyPlayed: []
};

// ========== EQUALIZER PRESETS ==========
const EQ_PRESETS = [
    { id: 1, name: "Oddiy", values: [0, 0, 0, 0, 0] },
    { id: 2, name: "Bass", values: [6, 4, 0, -2, -4] },
    { id: 3, name: "Pop", values: [-2, 2, 4, 2, -2] },
    { id: 4, name: "Rock", values: [4, 2, -2, 2, 4] },
    { id: 5, name: "Jazz", values: [2, 0, 2, 4, 2] },
    { id: 6, name: "Klassik", values: [0, 0, 0, 2, 4] },
    { id: 7, name: "Hip-Hop", values: [6, 4, 0, 2, -2] },
    { id: 8, name: "Ovoz", values: [-2, 0, 4, 4, 2] }
];

// ========== AUDIO QUALITY OPTIONS ==========
const AUDIO_QUALITY = [
    { id: 'mq', name: "O'rta Sifat (MQ)", bitrate: "128 kbps", description: "Kamroq trafik sarflaydi" },
    { id: 'hq', name: "Yuqori Sifat (HQ)", bitrate: "320 kbps", description: "Tavsiya etiladi" },
    { id: 'loud', name: "Loud", bitrate: "320 kbps", description: "Kuchaytirilgan bass" }
];

// ========== LYRICS (Sample) ==========
const LYRICS = {
    1: {
        trackId: 1,
        lines: [
            { time: 0, text: "Onam, mening aziz onam" },
            { time: 4, text: "Sizni ko'rgim keladi doim" },
            { time: 8, text: "Har kun sog'inib yashayapman" },
            { time: 12, text: "Sizning mehringiz bilan yashayman" },
            { time: 18, text: "..." }
        ]
    },
    2: {
        trackId: 2,
        lines: [
            { time: 0, text: "Yomg'ir yog'yapti..." },
            { time: 5, text: "Ko'zlarimda yoshlar" },
            { time: 10, text: "..." }
        ]
    }
};

// ========== FEATURED ==========
const FEATURED_ALBUM = {
    title: "KONSTA",
    subtitle: '"Odamlar nima deydi?"',
    description: "Haqiqiy hislar, chuqur ma'no va zamonaviy ohanglar uyg'unligi. Yangi albomni birinchilardan bo'lib tinglang.",
    badge: "Premyera",
    cover: "linear-gradient(135deg, #57534e 0%, #1c1917 50%, #92400e 100%)"
};
