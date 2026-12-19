FROM node:20-alpine

RUN apk add --no-cache openssl libc6-compat

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install

COPY . .
RUN npx prisma generate && mkdir -p /app/persistent-db /app/uploads

EXPOSE 8000

CMD ["sh", "-c", "node scripts/initPersistentStorage.mjs && exec node server.js"]
