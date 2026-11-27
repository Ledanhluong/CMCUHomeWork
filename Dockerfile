# Docker: build và chạy ứng dụng "Nhóm việc" (Node.js >= 22.13, không cần npm install)
FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY backend ./backend
COPY frontend ./frontend
COPY database ./database
ENV HOST=0.0.0.0 PORT=3000 DB_FILE=/data/nhomviec.db COOKIE_SECURE=false
VOLUME ["/data"]
EXPOSE 3000
CMD ["node", "--disable-warning=ExperimentalWarning", "backend/server.js"]
