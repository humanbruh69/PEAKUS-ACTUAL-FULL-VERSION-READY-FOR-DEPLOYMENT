# Study Spaces

Press **4** to enter Spaces. Select a video to start solo, or use **Study rooms** to join a group. In a room, selecting a video changes playback for everyone. The shuffle button asks for confirmation in shared rooms.

Click the compass to browse during a session. Use the folder icon to create a collection or add and remove a video. Favorites, collections and the last 40 selections are saved in this browser. Use the chevron or the <kbd>&lt;</kbd> and <kbd>&gt;</kbd> keys to hide and restore the controls.

## Catalog

The app loads 30 built-in selections and 1,020 additional YouTube links from a separate cached bundle. The links were assembled from video search results and public embed metadata. Videos stream through YouTube and require a connection. Some entries show YouTube as the source when the creator name is unavailable. Time and weather filters use title keywords. City markers represent city centers, not precise filming locations. The map uses [Natural Earth public-domain land data](https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/).

## Optional YouTube checks

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select or create a project you can manage.
2. Open [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com) and select **Enable**.
3. Open [Credentials](https://console.cloud.google.com/apis/credentials), select **Create credentials** and choose **API key**.
4. Edit the key. Under **API restrictions**, choose **Restrict key**, select **YouTube Data API v3** and save. For a server with a fixed outbound IP, restrict application access to that IP too.
5. Add the key as `YOUTUBE_API_KEY` in your server's secret settings or your local ignored `.env` file. Restart the server. Never put it in a client variable, a commit or a chat message.
6. Run `npm run spaces:refresh` to check the catalog from the server environment. A full check makes 21 metadata requests in batches of 50. Without the key, the app still uses the bundled list and handles reported player errors.

The Node server checks the catalog on demand at `/api/spaces/status`, caching results for 24 hours. It hides videos reported as missing, private, age-restricted or unavailable for embedding. Region and viewer restrictions can still prevent playback. Static-only deployments use the bundled list. With the in-memory cache, the standalone command reports results and the running server manages its own cache.

## Optional Firebase cache

To share metadata across server instances, set `SPACES_FIRESTORE_CACHE=true` on a trusted server with [Application Default Credentials](https://cloud.google.com/docs/authentication/application-default-credentials) and read/write permissions for the configured Firestore database. The refresh command and server use the `catalog/spaces` document for public metadata. This requires no client write access. Existing room synchronization continues to use room documents. No catalog publication occurs by default.
