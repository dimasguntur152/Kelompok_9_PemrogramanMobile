FROM node:20-alpine

WORKDIR /app

# Install production dependencies only
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Copy backend source files
COPY server.js ./
COPY src/config ./src/config
COPY src/backend ./src/backend

# Create runtime upload directories
RUN mkdir -p uploads private_uploads/payment-proofs

ENV NODE_ENV=production
ENV DATA_STORE=mysql
ENV PORT=4000

EXPOSE 4000

CMD ["node", "server.js"]
