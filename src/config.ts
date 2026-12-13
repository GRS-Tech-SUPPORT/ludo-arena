/** Configuration centralisée (nom du produit, marque, valeurs publiques). */
export const APP = {
  name: 'LUDO ARENA',
  brand: 'GRS',
  logo: `${import.meta.env.BASE_URL}logo-grs.png`,
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL as string | undefined,
  supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
  youtubeVideoUrl: (import.meta.env.VITE_YOUTUBE_VIDEO_URL as string | undefined) || null,
  youtubeChannelUrl: (import.meta.env.VITE_YOUTUBE_CHANNEL_URL as string | undefined) || null,
  base: import.meta.env.BASE_URL,
  reactions: ['😂', '😭', '😡', '😎', '🔥', '❤️', '👏', '😱', '🤣', '👍'] as const,
} as const;

export const onlineConfigured = Boolean(APP.supabaseUrl && APP.supabaseAnonKey);
