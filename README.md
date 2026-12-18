# ATK Inventory Management System

Aplikasi **ATK Inventory Management System** berbasis PERN Stack (PostgreSQL, Express.js, React, Node.js + TypeScript & Drizzle ORM) yang dilengkapi fitur keamanan informasi **5A** (*Authentication, Authorization / Access Control, dan Accountability*).

---

## Ringkasan Pengembangan Fitur Keamanan

Berikut adalah daftar fitur keamanan yang telah dirancang, diimplementasikan, dan diuji pada proyek ini:

### 1. Access Control (Permission Matrix Table)
Fitur untuk mengatur dan membatasi hak akses pengguna berdasarkan role terhadap menu dan tindakan di dalam sistem.

- **Penempatan Menu**: Sidebar `Access Control` (ikon *Shield Check*), **hanya tampil dan dapat diakses oleh role Manager**.
- **Konsep UI**: Menggunakan **Permission Matrix Table** yang menampilkan seluruh role secara berdampingan tanpa dropdown:
  - **Permission**: Nama tindakan (teks tebal) dan kode permission (teks kecil abu-abu di bawahnya), dikelompokkan per modul (*Dashboard, Items, Employees, Allocations, Reports, Aktivitas Log, Access Control*).
  - **Manager**: Ditampilkan dengan ikon **Shield biru** (*Protected*) — seluruh permission selalu aktif dan tidak dapat diubah atau dinonaktifkan oleh siapa pun.
  - **Admin**: Menggunakan **Toggle Switch (ON/OFF)** yang dapat diatur oleh Manager.
  - **Karyawan (`USER`)**: Menggunakan **Toggle Switch (ON/OFF)** yang dapat diatur oleh Manager.
- **Ketentuan Keamanan**:
  - Perubahan toggle langsung tersimpan ke database (`PATCH /api/permissions/toggle`) dan langsung berlaku tanpa perlu restart.
  - Validasi dilakukan di **backend** menggunakan middleware `requirePermission(menuName, action)` — bukan hanya menyembunyikan tombol/menu di frontend.
  - Admin dan Karyawan tidak dapat membuka halaman `/access-control` baik melalui sidebar maupun akses URL langsung (ditolak dengan halaman *Akses Ditolak* dan status `403` di backend).
  - Permission `access_control.view` dan `access_control.edit` terkunci khusus Manager.

---

### 2. Accountability (Aktivitas Log)
Fitur untuk mencatat aktivitas penting pengguna secara otomatis agar setiap perubahan data dapat ditelusuri dan dipertanggungjawabkan.

- **Penempatan Menu**: Sidebar `Aktivitas Log` (ikon *Clipboard List*), terpisah dari menu Reports.
- **Aktivitas yang Dicatat Otomatis**:
  - **Authentication**: `LOGIN`, `LOGIN_FAILED` (status Gagal), `LOGOUT`, `REGISTER`, dan `SESSION_AUTO_LOCK`.
  - **Data Barang (Items)**: `CREATE_ITEM`, `UPDATE_ITEM`, `DELETE_ITEM`.
  - **Data Karyawan (Employees)**: `CREATE_EMPLOYEE`, `UPDATE_EMPLOYEE`, `DELETE_EMPLOYEE`.
  - **Permintaan & Distribusi (Allocations & Requests)**: `CREATE_ALLOCATION` (termasuk status Gagal saat stok kurang), `UPDATE_ALLOCATION`, `CREATE_REQUEST`, `APPROVE_REQUEST`, `REJECT_REQUEST`.
  - **Pengaturan Hak Akses & Keamanan**: `UPDATE_PERMISSION`, `ACCESS_DENIED`.
- **Fitur Halaman Aktivitas Log**:
  - Tabel riwayat menampilkan: **Waktu, Pengguna, Role, Aktivitas, Detail, Status (Berhasil/Gagal), dan Aksi**.
  - Pencarian berdasarkan **username**.
  - Filter berdasarkan **jenis aktivitas**.
  - Filter berdasarkan **tanggal**.
  - Tombol **Detail** untuk melihat informasi lengkap aktivitas dalam modal.
- **Ketentuan Keamanan (Immutability)**:
  - Catatan aktivitas bersifat **permanen (read-only)**.
  - Tidak ada fitur Edit atau Delete di UI, dan semua request `POST`/`PUT`/`PATCH`/`DELETE` ke `/api/activity-logs` ditolak secara eksplisit oleh backend (`403`).

---

### 3. Auto-Lock (Idle Session Timeout)
Fitur keamanan sesi yang secara otomatis mengunci akun pengguna apabila tidak terdapat aktivitas selama **5 menit (300 detik)**.

- **Cakupan**: Berlaku untuk seluruh role (**Manager**, **Admin**, dan **Karyawan**).
- **Aktivitas yang Mereset Timer**:
  - Gerakan mouse (`mousemove`), klik (`mousedown`/`click`), mengetik (`keydown`/`input`), menggulir halaman (`scroll`), sentuhan layar (`touchstart`), serta perpindahan navigasi/menu.
  - Aktivitas background sistem (`GET /api/user` dan `GET /api/permissions/me`) **tidak** mereset timer idle.
- **Mekanisme Penguncian (Frontend + Backend)**:
  - Frontend menjalankan idle tracker (`useIdleTimeout`) dan mengirim heartbeat ter-throttle (`POST /api/session/heartbeat`) saat ada aktivitas nyata pengguna.
  - Backend menyimpan `req.session.lastActivity` dan memvalidasi batas 5 menit pada setiap request API terautentikasi.
  - Saat idle mencapai 5 menit, sesi dihancurkan secara penuh di backend (`req.logout`, `req.session.destroy`, `clearCookie`), cache frontend dibersihkan, dan pengguna diarahkan ke `/login` dengan pesan:
    > *"Your session has expired due to inactivity. Please log in again to continue."*
  - Password tidak disimpan otomatis; pengguna wajib login kembali dengan username dan password.
  - Setiap kejadian Auto-Lock otomatis tercatat di **Aktivitas Log** sebagai **`Session Auto-Lock`** dengan detail *"Sesi dikunci karena tidak aktif selama 5 menit"*.

---

## Perubahan Database

Dua tabel baru ditambahkan pada PostgreSQL (didefinisikan di `shared/schema.ts`):

### 1. `role_permissions`
| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | `serial` (PK) | ID permission |
| `role` | `text` | Role pengguna (`MANAGER`, `ADMIN`, `USER`) |
| `menu_name` | `text` | Kode menu (`dashboard`, `items`, `employees`, `allocations`, `reports`, `activity_log`, `access_control`) |
| `can_view` | `boolean` | Izin melihat |
| `can_create` | `boolean` | Izin menambahkan |
| `can_edit` | `boolean` | Izin mengubah |
| `can_delete` | `boolean` | Izin menghapus |

### 2. `activity_logs`
| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | `serial` (PK) | ID aktivitas |
| `user_id` | `integer` | ID pengguna (nullable untuk login gagal dengan username tidak terdaftar) |
| `username` | `text` | Username pengguna |
| `role` | `text` | Role pengguna |
| `activity` | `text` | Kode jenis aktivitas |
| `description` | `text` | Detail keterangan aktivitas |
| `status` | `text` | `SUCCESS` atau `FAILED` |
| `created_at` | `timestamp` | Waktu pencatatan aktivitas |

---

## Endpoint API Baru & Diperbarui

| Method | Endpoint | Akses | Fungsi |
|---|---|---|---|
| `GET` | `/api/permissions/me` | Authenticated | Mengambil permission aktif milik user yang sedang login |
| `GET` | `/api/permissions` | Manager | Mengambil seluruh matrix permission |
| `PATCH` | `/api/permissions/toggle` | Manager | Mengaktifkan/menonaktifkan satu permission untuk Admin/Karyawan |
| `PUT` | `/api/permissions` | Manager | Memperbarui permission secara bulk |
| `GET` | `/api/activity-logs` | Sesuai permission `activity_log.view` | Mengambil riwayat aktivitas (mendukung query `username`, `activity`, `date`) |
| `POST` | `/api/session/heartbeat` | Authenticated | Memperbarui `lastActivity` sesi saat ada interaksi pengguna |
| `POST` | `/api/session/auto-lock` | Authenticated | Mengunci & menghancurkan sesi karena idle 5 menit serta mencatat log |
| `GET` | `/api/dashboard/summary` | Sesuai permission `dashboard.view` | Ringkasan data untuk Dashboard |
| `GET` | `/api/reports/summary` | Sesuai permission `reports.view` | Ringkasan data untuk Reports |
| `GET` | `/api/allocations/options` | Sesuai permission `allocations.view` | Opsi barang & karyawan untuk halaman Allocations |

---

## File Utama yang Dibuat & Dimodifikasi

- **Shared**:
  - `shared/schema.ts` — Skema `role_permissions`, `activity_logs`, `PERMISSION_CATEGORIES`, `ACTIVITY_LABELS`, dan schema validasi Zod.
- **Backend (`server/`)**:
  - `server/audit.ts` *(baru)* — Helper pencatatan `logActivity`.
  - `server/storage.ts` — Seeding default permission, query/upsert/toggle permission, serta insert/query `activity_logs`.
  - `server/auth.ts` — Logging autentikasi (`LOGIN`, `LOGIN_FAILED`, `LOGOUT`, `REGISTER`), middleware idle timeout 5 menit, `/api/session/heartbeat`, dan `/api/session/auto-lock`.
  - `server/routes.ts` — Middleware `requirePermission`, proteksi seluruh route, endpoint Access Control & Aktivitas Log (read-only).
- **Frontend (`client/src/`)**:
  - `client/src/pages/access-control.tsx` *(baru)* — Halaman Permission Matrix Table.
  - `client/src/pages/activity-log.tsx` *(baru)* — Halaman Aktivitas Log dengan pencarian, filter, dan modal detail.
  - `client/src/hooks/use-idle-timeout.tsx` *(baru)* — Idle timer 5 menit + heartbeat + auto-lock.
  - `client/src/hooks/use-permissions.tsx` — Hook permission dinamis dari `/api/permissions/me`.
  - `client/src/hooks/use-auth.tsx` — Integrasi `useIdleTimeout` dan pembersihan cache saat logout/login.
  - `client/src/lib/protected-route.tsx` — Proteksi route berdasarkan permission & `managerOnly`.
  - `client/src/lib/queryClient.ts` — Penanganan global response `401 SESSION_TIMEOUT`.
  - `client/src/components/layout.tsx` — Sidebar dinamis (menambahkan `Aktivitas Log` & `Access Control` khusus Manager).
  - `client/src/pages/auth-page.tsx` — Banner pesan session expired pada halaman Login.
  - `client/src/App.tsx`, `items.tsx`, `employees.tsx`, `allocations.tsx`, `dashboard.tsx`, `reports.tsx` — Integrasi route dan tombol aksi berbasis permission dinamis.

---

## Cara Menjalankan Aplikasi

1. Pastikan PostgreSQL berjalan dan file `.env` sudah berisi `DATABASE_URL` serta `SESSION_SECRET`.
2. Jalankan server pengembangan:
   ```bash
   npm run dev
   ```
3. Atau build dan jalankan mode produksi:
   ```bash
   npm run build
   npm start
   ```
4. Buka aplikasi di browser (default `http://localhost:3000`).
