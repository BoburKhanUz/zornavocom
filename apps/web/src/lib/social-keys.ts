/** React Query kalitlari: ijtimoiy qatlam va kashfiyot. */
export const sk = {
  comments: (trackId: string) => ['social', 'comments', trackId] as const,
  replies: (commentId: string) => ['social', 'replies', commentId] as const,
  recommendations: ['social', 'recommendations'] as const,
  discoverWeekly: ['social', 'discover-weekly'] as const,
  moods: ['social', 'moods'] as const,
  mood: (id: string) => ['social', 'mood', id] as const,
  savedAlbums: ['library', 'albums'] as const,
  user: (id: string) => ['social', 'user', id] as const,
  userPlaylists: (id: string) => ['social', 'user', id, 'playlists'] as const,
  followedUsers: ['social', 'following', 'users'] as const,
  sharedPlaylist: (token: string) => ['playlist', 'shared', token] as const,
};
