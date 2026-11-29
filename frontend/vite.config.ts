import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({plugins: [react()], server:{port:5173,proxy:{'/api':process.env.BACKEND_ORIGIN ?? 'http://127.0.0.1:4173'}}})
