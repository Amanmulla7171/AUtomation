FROM node:20-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

COPY schema.sql server.js ./
COPY public ./public

EXPOSE 3080

CMD ["node", "server.js"]
