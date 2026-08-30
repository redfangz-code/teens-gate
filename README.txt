TEENS GATE — FULL-STACK EXPANSION v6

This build combines the previous Teens Gate prototype, backend, messaging, groups, file uploads, sticker creator, and group LIVE calls, plus the new learning/community systems.

FEATURES
- Accounts for ages 13–17, password hashing and JWT sessions
- Profiles with avatar, bio, favorite topics and theme selection
- Home, personalized/community feed, likes, comments and saved posts
- Follow/unfollow creators
- Discover creators with message/block/report controls
- Direct messaging and group chats
- File uploads up to 25 MB and authenticated downloads
- Sticker creator and sticker messaging
- Group LIVE calls using WebRTC signaling: mute, camera, screen share, leave call
- XP, levels and achievement badges
- Skill progress and skill-map nodes
- Challenges with XP rewards
- Learning Rooms
- Events
- Private Vault for notes, ideas and study plans
- Resource Library
- Skill-based Competitions
- Project tasks for basic collaboration
- Structured Skill Help Board (safety-first alternative to unrestricted mentoring)
- Study Assistant with explain/quiz/hint/study-plan modes
- Notifications
- Safety Center with messaging/profile privacy settings
- Search

RUN
1. npm install
2. npm start
3. Open http://localhost:3000

PRODUCTION NOTES
- Set a strong JWT_SECRET environment variable.
- Deploy behind HTTPS for camera, microphone and screen-sharing browser APIs.
- Add object storage, malware scanning, stricter MIME/content validation, backups, CSRF protection, audit logging and professional moderation before public deployment.
- WebRTC currently uses a public STUN server and a peer-to-peer mesh; large calls should move to an SFU architecture.
- The Study Assistant in this demo is local guidance logic, not a hosted LLM integration.
