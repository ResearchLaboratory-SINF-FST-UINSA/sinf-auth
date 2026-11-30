### 1. Inisiasi Proyek (Vite + React + TS)

Jalankan perintah ini di terminal:

```bash

sudo apt-get update
sudo apt-get install nodejs npm
# Membuat proyek baru dengan template React TypeScript
npm create vite@latest frontend -- --template react-ts
## create-vite@9.2.0 > y
## Which linter to use? > ESLint
## Install with npm and start now? > Yes

# Masuk ke folder proyek dan instal dependensi bawaan
cd frontend
npm install

```

### 2. Instalasi Tailwind CSS

```bash
# npm install -D tailwindcss postcss autoprefixer
npm uninstall postcss autoprefixer
npm install @tailwindcss/vite tailwindcss

# npx tailwindcss init -p

```

Buka file konfigurasi Vite Anda (vite.config.js atau vite.config.ts), lalu tambahkan plugin Tailwind:
```typescript
import { defineConfig } from 'vite'
import react from '@vitejs/react-swc' // atau @vitejs/plugin-react
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
})
```
Buka file CSS utama Anda (biasanya src/index.css atau src/App.css), hapus semua isinya, dan cukup masukkan baris ini:

```css
@import "tailwindcss";
```


### 3. Konfigurasi Path Alias (Wajib untuk shadcn/ui)

Vite dan TypeScript memerlukan konfigurasi agar bisa membaca path `@/components/...`.

```bash
npm install -D @types/node

```

**A. Buka `vite.config.ts` dan ubah menjadi:**

```typescript
import path from "path"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
})

```

**B. Buka `tsconfig.json` , tambahkan `baseUrl` dan `paths` di dalam `compilerOptions`:**

```json
{
  "files": [],
  "references": [
    { "path": "./tsconfig.app.json" },
    { "path": "./tsconfig.node.json" }
  ],
  "compilerOptions": {
    "baseUrl": ".",
    "paths": {
      "@/*": ["./src/*"]
    }
  }
}
```
**B. Buka `tsconfig.app.json` , tambahkan `baseUrl` dan `paths` di dalam `compilerOptions`:**

```json
{
  "compilerOptions": {
    "tsBuildInfoFile": "./node_modules/.tmp/tsconfig.app.tsbuildinfo",
    "target": "es2023",
    "lib": ["ES2023", "DOM"],
    "module": "esnext",
    "types": ["vite/client"],
    "allowArbitraryExtensions": true,
    "skipLibCheck": true,

    /* Bundler mode */
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true,
    "moduleDetection": "force",
    "noEmit": true,
    "jsx": "react-jsx",

    /* Linting */
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "erasableSyntaxOnly": true,
    "noFallthroughCasesInSwitch": true,

    /* Mengabaikan warning baseUrl dari TypeScript versi baru */
    "ignoreDeprecations": "6.0"
  },
  "include": ["src"]
}
```


### 4. Instalasi dan Inisiasi shadcn/ui

```bash
npx shadcn@latest init
# shadcn@4.21.0 > y
# Select a component library › Base UI (Recommended)
# Which preset would you like to use? › Nova

```

*Akan muncul beberapa pertanyaan di terminal, Anda bisa memilih default (tekan Enter) untuk gaya, warna dasar, dan biarkan opsi CSS variables bernilai `yes`.*

### 5. Instalasi Core Library (API, State, Form, Router)

Anda bisa menginstal semua library pendukung dalam satu perintah:

```bash
# Routing & Ikon
npm install react-router-dom lucide-react

# API Client & State Management
npm install axios @tanstack/react-query zustand

# Form Management & Validation Zod
npm install react-hook-form @hookform/resolvers zod

```

### 6. Instalasi Tools Kerapian Tim (Prettier & Husky)

```bash
# Instal plugin
npm install -D prettier eslint-config-prettier husky lint-staged

# Aktifkan Husky di Git
npx husky init

```

**Konfigurasi lint-staged:**
Tambahkan baris berikut di bagian paling bawah file `package.json`:

```json
  "lint-staged": {
    "*.{js,jsx,ts,tsx}": [
      "eslint --fix",
      "prettier --write"
    ]
  }

```

Ubah file `.husky/pre-commit` menjadi satu baris ini saja:

```bash
npx lint-staged

```

masuk ke Command palete (tekan Ctrl + Shift + P)
pilih Preferences: Open User Settings (JSON)
Tambahkan baris konfigurasi berikut di dalam kurung kurawal { ... }:

```json
"css.lint.unknownAtRules": "ignore"
```

### 7. Jalankan Proyek

```bash
npm run dev -- --host

```

*Langkah tambahan*
### Langkah 1: Simpan Setup Awal & Buat Branch (Git)

Status file Anda masih **`U` (Untracked)** dan Anda masih berada di branch `main`. Amankan setup awal ini ke GitHub dan siapkan branch kerja.

Jalankan perintah berikut di terminal (pastikan berada di dalam folder `frontend`):

```bash
# 1. Simpan semua konfigurasi awal ke main
git add .
git commit -m "chore: setup vite react ts tailwind and shadcn"
git push -u origin main

# 2. Buat dan push branch develop & staging
git checkout -b develop
git push -u origin develop
git branch staging
git push origin staging

# 3. Buat branch khusus untuk fitur login dari develop
git checkout -b feature/login-page

```

---

### Langkah 2: Tambah Komponen shadcn untuk Form Login

Halaman login membutuhkan Card, Input, Label, dan Form. Tambahkan komponen ini via CLI shadcn:

```bash
npx shadcn@latest add card input label form

```

---

### Langkah 3: Siapkan Struktur Folder & Buat Halaman Login

Buat folder `pages` atau `features` di dalam `src`:

```text
src/
├── components/ui/
├── pages/
│   └── LoginPage.tsx
├── App.tsx
└── main.tsx

```

Buat file **`src/pages/LoginPage.tsx`**:

```tsx
import { useState } from "react"
import { useForm } from "react-hook-form"
import { z } from "zod"
import { zodResolver } from "@hookform/resolvers/zod"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

const loginSchema = z.object({
  email: z.string().email("Format email tidak valid"),
  password: z.string().min(6, "Password minimal 6 karakter"),
})

type LoginFormValues = z.infer<typeof loginSchema>

export default function LoginPage() {
  const [isLoading, setIsLoading] = useState(false)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
  })

  const onSubmit = (data: LoginFormValues) => {
    setIsLoading(true)
    console.log("Data login:", data)
    // Di sini nanti integrasi Axios / TanStack Query
    setTimeout(() => setIsLoading(false), 1000)
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-2xl font-bold">Login</CardTitle>
          <CardDescription>
            Masukkan akun Anda untuk masuk ke sistem One Gate.
          </CardDescription>
        </CardHeader>
        <form onSubmit={handleSubmit(onSubmit)}>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                placeholder="nama@domain.com"
                {...register("email")}
              />
              {errors.email && (
                <p className="text-xs text-red-500">{errors.email.message}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                placeholder="••••••••"
                {...register("password")}
              />
              {errors.password && (
                <p className="text-xs text-red-500">
                  {errors.password.message}
                </p>
              )}
            </div>
          </CardContent>
          <CardFooter>
            <Button type="submit" className="w-full" disabled={isLoading}>
              {isLoading ? "Memproses..." : "Masuk"}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  )
}

```

Panggil komponen tersebut di **`src/App.tsx`**:

```tsx
import LoginPage from "@/pages/LoginPage"

export default function App() {
  return (
    <main>
      <LoginPage />
    </main>
  )
}

```
### Langkah 4: Buat gitignore
```bash
cd /data/project/frontend-lab/frontend-lab-react-fe

cat <<EOT > .gitignore
# Dependencies
node_modules/

# Environment variables
.env
.env.*
!.env.example

# Build output
dist/
build/

# Logs
*.log
npm-debug.log*
EOT
```


### 8. Inisiasi Git & Struktur Branch

```bash
git config --global init.defaultBranch main
git branch -M main
git remote add origin https://github.com/UmarAziz01/frontend-lab-react-fe

# Push kode bawaan React ke main
git add .
git commit -m "chore: initial commit react setup"
git push -u origin main

# Buat dan push branch staging & develop
git branch staging
git branch develop
git push origin staging develop

```

### 9. Workflow Harian (Contoh: Membuat Halaman Login)

```bash
# 1. Pastikan selalu mulai dari develop yang paling update
git checkout develop
git pull origin develop

# 2. Buat branch fitur baru untuk login
git checkout -b feature/login-page

# 3. [Proses Coding] Buat komponen UI dan logika login di teks editor Anda...

# 4. Simpan, commit, dan push branch fitur ke remote
git add .
git commit -m "feat: membuat UI halaman login dan form validasi"
git push -u origin feature/login-page

```

### 10. Code Review & Pull Request (PR)

* Buka repository di GitHub.
* Buat Pull Request dari branch `feature/login-page` menuju branch **`develop`** (jangan ke `main`).
* Lakukan *code review* dengan tim. Jika disetujui, Merge ke `develop`.

### 11. Tahap Rilis / Deployment

* **Testing:** Jika kumpulan fitur di `develop` sudah siap dites, buat PR untuk merge `develop` ke **`staging`**.
* **Production:** Jika sudah lolos testing di staging dan aman, buat PR untuk merge `staging` ke **`main`** untuk rilis akhir.
