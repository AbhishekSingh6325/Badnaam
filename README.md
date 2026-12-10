# Badnaam POS v33 (MongoDB Atlas + Render Ready)
## Local Run:
1. `cd client && npm install && npm run build`
2. `cd server && npm install && npm start`

## Render + MongoDB Atlas Free Cloud Deployment:
1. Push project to GitHub.
2. Create a free M0 cluster on MongoDB Atlas, whitelist `0.0.0.0/0`, and copy the connection string (`MONGODB_URI`).
3. On Render -> New Web Service -> Connect GitHub repo:
   - Build Command: `npm run build`
   - Start Command: `npm start`
   - Environment Variable: `MONGODB_URI` = your MongoDB Atlas URI
