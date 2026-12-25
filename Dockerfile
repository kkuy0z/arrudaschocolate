FROM node:22-alpine

ENV NODE_ENV=production

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

# Ensure the uploads directory exists at runtime.
RUN mkdir -p /app/uploads

ENV PORT=3000
EXPOSE 3000

CMD ["npm", "start"]
