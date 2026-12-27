FROM node:22-alpine

ENV NODE_ENV=production

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

# Ensure the uploads directory exists at runtime.
RUN mkdir -p /app/uploads

# Hostless runtime exposes the application on port 8000.
ENV PORT=8000
EXPOSE 8000

CMD ["npm", "start"]
