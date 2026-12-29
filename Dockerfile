FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
# The game and the visit counts are saved in /data. Attach a disk there to keep them.
# The server starts as admin only to take over that disk, then runs as user 1000.
ENV DATA_DIR=/data PORT=8080 RUN_AS=1000
EXPOSE 8080
CMD ["node", "server.js"]
