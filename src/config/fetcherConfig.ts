/**
 * Configurable base URL for the media format extraction endpoint.
 * POST `${API_BASE_URL}/extract` with JSON body `{ "url": "..." }`.
 * Expected JSON response:
 * {
 *   "title": "string",
 *   "thumbnail": "string",
 *   "formats": [
 *     { "id": "string", "ext": "mp3" | "m4a" | "mp4" | ..., "quality": "string", "download_url": "string" }
 *   ]
 * }
 */
export const API_BASE_URL = 'https://media-api-gamma.vercel.app';
