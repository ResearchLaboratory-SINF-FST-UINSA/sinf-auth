import React, { useState } from 'react';
import {
  Terminal, Monitor, Database, Cpu, Box, HardDrive, Globe,
  Copy, ExternalLink, Key, ShieldCheck, Check, Search,
  Play, RotateCcw, Plus, X, Clock, Activity, FolderOpen
} from 'lucide-react';

type TabType = 'ssh' | 'rdp' | 'db' | 'compute' | 'containers' | 'storage' | 'tunnel';

export default function RemoteGatewayPage() {
  const [activeTab, setActiveTab] = useState<TabType>('ssh');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [showTokenModal, setShowTokenModal] = useState(false);
  const [generatedToken, setGeneratedToken] = useState('sinf_tmp_9f8a7d6c5b4e3a2f1d0c9b8a');

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const regenerateToken = () => {
    const randomHex = Array.from({ length: 24 }, () =>
      Math.floor(Math.random() * 16).toString(16)
    ).join('');
    setGeneratedToken(`sinf_tmp_${randomHex}`);
  };

  const tabs: { id: TabType; label: string; icon: React.ElementType; count: number }[] = [
    { id: 'ssh', label: 'SSH Gateway', icon: Terminal, count: 3 },
    { id: 'rdp', label: 'RDP / VNC Desktop', icon: Monitor, count: 2 },
    { id: 'db', label: 'Remote DB (SQL)', icon: Database, count: 3 },
    { id: 'compute', label: 'Jupyter & Web IDE', icon: Cpu, count: 3 },
    { id: 'containers', label: 'Container & Logs', icon: Box, count: 3 },
    { id: 'storage', label: 'Object Storage', icon: HardDrive, count: 2 },
    { id: 'tunnel', label: 'Webhook Tunnel', icon: Globe, count: 2 },
  ];

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-zinc-900 p-6 font-sans">
      {/* Breadcrumb */}
      <div className="text-xs text-zinc-500 mb-2 flex items-center gap-1.5">
        <span>SINF Gate</span>
        <span>&gt;</span>
        <span className="text-zinc-800 font-medium">Remote Gateway</span>
      </div>

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-900">Remote Gateway</h1>
          <p className="text-sm text-zinc-500 mt-0.5">
            Akses terpusat untuk SSH, Remote Desktop, Database, Compute, Container, Storage, dan Tunneling Lab SI.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowKeyModal(true)}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium bg-white border border-zinc-200 rounded-lg hover:bg-zinc-50 text-zinc-700 transition"
          >
            <Key className="w-3.5 h-3.5" />
            SSH Keys (2)
          </button>
          <button
            onClick={() => setShowTokenModal(true)}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium bg-zinc-900 text-white rounded-lg hover:bg-zinc-800 transition"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Ephemeral Token
          </button>
        </div>
      </div>

      {/* Gateway Status Strip */}
      <div className="bg-white border border-zinc-200 rounded-xl p-3.5 mb-6 flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-600">
        <div className="flex items-center gap-2.5">
          <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
          <span>
            Zero-Trust Gateway Aktif (<code className="bg-zinc-100 px-1.5 py-0.5 rounded text-zinc-800">gw.sinflab.my.id</code>) — Seluruh sesi diautentikasi via Keycloak SSO & tercatat di audit log.
          </span>
        </div>
        <span className="text-zinc-400 font-mono text-[11px]">Session TTL: 03:54:12</span>
      </div>

      {/* Navigation Tabs & Search */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b border-zinc-200 pb-3 mb-6">
        <div className="flex flex-wrap gap-1.5">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition ${
                  isActive
                    ? 'bg-zinc-900 text-white'
                    : 'bg-white text-zinc-600 border border-zinc-200 hover:bg-zinc-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                    isActive ? 'bg-zinc-700 text-zinc-200' : 'bg-zinc-100 text-zinc-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full xl:w-64">
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Filter host, service, atau port..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-zinc-200 rounded-lg focus:outline-none focus:border-zinc-400"
          />
        </div>
      </div>

      {/* 1. SSH GATEWAY */}
      {activeTab === 'ssh' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            {
              id: 'ssh-1',
              name: 'lab-linux-01.internal',
              desc: 'Server Praktikum Administrasi Sistem, Bash & Jaringan',
              os: 'Ubuntu 24.04 LTS • 4 vCPU / 8 GB',
              cmd: 'ssh -J aziz@gw.sinflab.my.id aziz@10.24.10.11',
              status: 'Online',
            },
            {
              id: 'ssh-2',
              name: 'capstone-node-02.internal',
              desc: 'Node Deployment & Staging Proyek Capstone SI',
              os: 'Debian 12 • 8 vCPU / 16 GB',
              cmd: 'ssh -J aziz@gw.sinflab.my.id deploy@10.24.10.24',
              status: 'Online',
            },
            {
              id: 'ssh-3',
              name: 'sec-sandbox.internal',
              desc: 'Sandbox Pengujian Keamanan Aplikasi & Audit OWASP',
              os: 'Kali / Ubuntu Server • 4 vCPU / 8 GB',
              cmd: 'ssh -J aziz@gw.sinflab.my.id auditor@10.24.10.50',
              status: 'Online',
            },
          ]
            .filter((i) => i.name.includes(searchQuery.toLowerCase()) || i.desc.toLowerCase().includes(searchQuery.toLowerCase()))
            .map((item) => (
              <div key={item.id} className="bg-white border border-zinc-200 rounded-xl p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-mono font-semibold text-zinc-900">{item.name}</span>
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-zinc-100 text-zinc-700 border border-zinc-200">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                      {item.status}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 mb-3">{item.desc}</p>
                  <div className="text-[11px] text-zinc-400 mb-3">{item.os}</div>
                  <div className="bg-zinc-50 border border-zinc-200 rounded-lg p-2.5 font-mono text-[11px] text-zinc-700 break-all mb-4">
                    {item.cmd}
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-3 border-t border-zinc-100">
                  <button
                    onClick={() => handleCopy(item.id, item.cmd)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-zinc-200 rounded-lg hover:bg-zinc-50 text-zinc-700"
                  >
                    {copiedId === item.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedId === item.id ? 'Tersalin' : 'Copy CLI'}
                  </button>
                  <button className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-zinc-900 text-white rounded-lg hover:bg-zinc-800">
                    <Terminal className="w-3.5 h-3.5" />
                    Web Shell
                  </button>
                </div>
              </div>
            ))}
        </div>
      )}

      {/* 2. RDP / VNC DESKTOP GATEWAY */}
      {activeTab === 'rdp' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[
            {
              id: 'rdp-1',
              name: 'ERP & Enterprise Lab (Windows Server 2022)',
              protocol: 'RDP • Port 3389 (Guacamole)',
              specs: '4 vCPU • 16 GB RAM • SAP GUI, Odoo Client, Power BI Desktop',
              session: 'Tersedia (12/30 slot aktif)',
            },
            {
              id: 'rdp-2',
              name: 'Linux GUI & Network Simulation Workstation',
              protocol: 'VNC / XRDP • Port 5901 (Guacamole)',
              specs: '4 vCPU • 8 GB RAM • Ubuntu Desktop, Wireshark, GNS3, Bizagi',
              session: 'Tersedia (5/25 slot aktif)',
            },
          ].map((item) => (
            <div key={item.id} className="bg-white border border-zinc-200 rounded-xl p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <h3 className="text-sm font-semibold text-zinc-900">{item.name}</h3>
                  <span className="text-[11px] font-mono bg-zinc-100 border border-zinc-200 px-2 py-0.5 rounded text-zinc-700">
                    {item.protocol}
                  </span>
                </div>
                <p className="text-xs text-zinc-500 mb-3">{item.specs}</p>
                <p className="text-[11px] text-zinc-400 mb-4">{item.session}</p>
              </div>
              <div className="flex items-center gap-2 pt-3 border-t border-zinc-100">
                <button className="px-3 py-1.5 text-xs font-medium bg-white border border-zinc-200 rounded-lg hover:bg-zinc-50 text-zinc-700">
                  Unduh Profil .RDP
                </button>
                <button className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-zinc-900 text-white rounded-lg hover:bg-zinc-800">
                  <ExternalLink className="w-3.5 h-3.5" />
                  Buka Remote Desktop
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 3. REMOTE DB BY SQL */}
      {activeTab === 'db' && (
        <div className="bg-white border border-zinc-200 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold text-zinc-500 uppercase">
                <th className="py-3 px-4">Database / Schema</th>
                <th className="py-3 px-4">Engine</th>
                <th className="py-3 px-4">Proxy Endpoint</th>
                <th className="py-3 px-4">Permission</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 text-xs">
              {[
                {
                  id: 'db-1',
                  name: 'db_capstone_aziz',
                  engine: 'PostgreSQL 16',
                  host: 'sql-gw.sinflab.my.id:15432',
                  role: 'OWNER (Read/Write)',
                  uri: `postgresql://aziz:${generatedToken}@sql-gw.sinflab.my.id:15432/db_capstone_aziz`,
                },
                {
                  id: 'db-2',
                  name: 'praktikum_basdat_2026',
                  engine: 'MariaDB 11.4',
                  host: 'sql-gw.sinflab.my.id:13306',
                  role: 'STUDENT_SCHEMA',
                  uri: `mysql://aziz:${generatedToken}@sql-gw.sinflab.my.id:13306/praktikum_basdat_2026`,
                },
                {
                  id: 'db-3',
                  name: 'dataset_riset_analytics',
                  engine: 'PostgreSQL + pgvector',
                  host: 'sql-gw.sinflab.my.id:15433',
                  role: 'READ_ONLY',
                  uri: `postgresql://aziz:${generatedToken}@sql-gw.sinflab.my.id:15433/dataset_riset_analytics`,
                },
              ].map((db) => (
                <tr key={db.id} className="hover:bg-zinc-50/70">
                  <td className="py-3.5 px-4 font-mono font-medium text-zinc-900">{db.name}</td>
                  <td className="py-3.5 px-4 text-zinc-600">{db.engine}</td>
                  <td className="py-3.5 px-4 font-mono text-zinc-600">{db.host}</td>
                  <td className="py-3.5 px-4">
                    <span className="px-2 py-0.5 text-[11px] bg-zinc-100 border border-zinc-200 rounded-full text-zinc-700">
                      {db.role}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        onClick={() => handleCopy(db.id, db.uri)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-white border border-zinc-200 rounded-md hover:bg-zinc-50 text-zinc-700"
                      >
                        {copiedId === db.id ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                        {copiedId === db.id ? 'URI Disalin' : 'Copy URI'}
                      </button>
                      <button className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-zinc-900 text-white rounded-md hover:bg-zinc-800">
                        CloudBeaver SQL
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 4. JUPYTER & WEB IDE */}
      {activeTab === 'compute' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            {
              title: 'JupyterLab Data Science',
              badge: 'Python 3.11 • PyTorch / Scikit',
              desc: 'Lingkungan notebook terisolasi dengan akses dataset publik lab untuk praktikum Data Mining & Text Analytics.',
              quota: 'Limit: 4 vCPU • 8 GB RAM',
              action: 'Buka JupyterLab',
            },
            {
              title: 'GPU Compute Node (Skripsi AI)',
              badge: 'CUDA 12 • Shared VRAM',
              desc: 'Akses terjadwal untuk fine-tuning model NLP/Computer Vision mahasiswa tugas akhir.',
              quota: 'Status: Antrean Kosong',
              action: 'Request GPU Session',
            },
            {
              title: 'VS Code Web (Code-Server)',
              badge: 'Browser IDE • Git Integrated',
              desc: 'Editor kode berbasis browser yang langsung ter-mount ke volume proyek mahasiswa tanpa konfigurasi lokal.',
              quota: 'Storage: 20 GB Persistent',
              action: 'Buka Web IDE',
            },
          ].map((item, idx) => (
            <div key={idx} className="bg-white border border-zinc-200 rounded-xl p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <h3 className="text-sm font-semibold text-zinc-900">{item.title}</h3>
                </div>
                <span className="inline-block text-[11px] font-mono bg-zinc-100 border border-zinc-200 px-2 py-0.5 rounded text-zinc-700 mb-3">
                  {item.badge}
                </span>
                <p className="text-xs text-zinc-500 mb-4">{item.desc}</p>
              </div>
              <div>
                <div className="text-[11px] text-zinc-400 mb-3">{item.quota}</div>
                <button className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-zinc-900 text-white rounded-lg hover:bg-zinc-800">
                  <Play className="w-3.5 h-3.5" />
                  {item.action}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 5. CONTAINER & APP CONSOLE */}
      {activeTab === 'containers' && (
        <div className="bg-white border border-zinc-200 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold text-zinc-500 uppercase">
                <th className="py-3 px-4">Service / Stack</th>
                <th className="py-3 px-4">Image / Runtime</th>
                <th className="py-3 px-4">Subdomain</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Kontrol</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 text-xs">
              {[
                {
                  name: 'arsip-pintar-api',
                  image: 'ghcr.io/sinflab/arsippintar-backend:latest',
                  domain: 'api.arsippintar.sinflab.my.id',
                  status: 'Running (14d)',
                },
                {
                  name: 'capstone-kel04-web',
                  image: 'node:20-alpine (Next.js)',
                  domain: 'kel04-si.sinflab.my.id',
                  status: 'Running (2d)',
                },
                {
                  name: 'uinsagpt-crawler-worker',
                  image: 'python:3.11-slim (Scrapy)',
                  domain: 'Internal Worker',
                  status: 'Running (6h)',
                },
              ].map((c, idx) => (
                <tr key={idx} className="hover:bg-zinc-50/70">
                  <td className="py-3.5 px-4 font-mono font-medium text-zinc-900">{c.name}</td>
                  <td className="py-3.5 px-4 font-mono text-[11px] text-zinc-500">{c.image}</td>
                  <td className="py-3.5 px-4 text-zinc-700">{c.domain}</td>
                  <td className="py-3.5 px-4">
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] bg-zinc-100 border border-zinc-200 text-zinc-700">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                      {c.status}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-white border border-zinc-200 rounded-md hover:bg-zinc-50 text-zinc-700">
                        <Activity className="w-3 h-3" />
                        Live Logs
                      </button>
                      <button className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-white border border-zinc-200 rounded-md hover:bg-zinc-50 text-zinc-700">
                        <RotateCcw className="w-3 h-3" />
                        Restart
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 6. OBJECT STORAGE (MINIO) */}
      {activeTab === 'storage' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[
            {
              id: 's3-1',
              bucket: 'capstone-arsip-pintar',
              endpoint: 'https://s3.sinflab.my.id',
              usage: '4.2 GB / 25 GB Terpakai',
              policy: 'Private • Presigned URL Enabled',
            },
            {
              id: 's3-2',
              bucket: 'student-aziz-sandbox',
              endpoint: 'https://s3.sinflab.my.id',
              usage: '640 MB / 5 GB Terpakai',
              policy: 'Public-Read Assets',
            },
          ].map((s3) => (
            <div key={s3.id} className="bg-white border border-zinc-200 rounded-xl p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-mono font-semibold text-zinc-900">{s3.bucket}</span>
                  <span className="text-[11px] bg-zinc-100 border border-zinc-200 px-2 py-0.5 rounded text-zinc-700">
                    S3 Compatible
                  </span>
                </div>
                <p className="text-xs text-zinc-500 mb-1">Endpoint: <code className="text-zinc-700">{s3.endpoint}</code></p>
                <p className="text-xs text-zinc-500 mb-3">Policy: {s3.policy}</p>
                <div className="text-[11px] text-zinc-400 mb-4">{s3.usage}</div>
              </div>
              <div className="flex items-center gap-2 pt-3 border-t border-zinc-100">
                <button
                  onClick={() => handleCopy(s3.id, s3.endpoint)}
                  className="px-3 py-1.5 text-xs font-medium bg-white border border-zinc-200 rounded-lg hover:bg-zinc-50 text-zinc-700"
                >
                  {copiedId === s3.id ? 'Endpoint Disalin' : 'Copy S3 Endpoint'}
                </button>
                <button className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-zinc-900 text-white rounded-lg hover:bg-zinc-800">
                  <FolderOpen className="w-3.5 h-3.5" />
                  Buka MinIO Browser
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 7. API & WEBHOOK TUNNELING */}
      {activeTab === 'tunnel' && (
        <div className="space-y-4">
          <div className="bg-white border border-zinc-200 rounded-xl p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">Quick Localhost Tunnel (FRP / Cloudflared)</h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Ekspos port lokal laptop Anda ke HTTPS publik sementara untuk pengujian webhook Payment Gateway, WhatsApp Bot, atau demo dosen.
                </p>
              </div>
              <button className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-zinc-900 text-white rounded-lg hover:bg-zinc-800">
                <Plus className="w-3.5 h-3.5" />
                Buat Subdomain Tunnel
              </button>
            </div>

            <div className="bg-zinc-50 border border-zinc-200 rounded-lg p-3 font-mono text-xs text-zinc-800 flex items-center justify-between gap-2">
              <span>sinf-tunnel http 8000 --subdomain aziz-demo --token {generatedToken.slice(0, 14)}...</span>
              <button
                onClick={() =>
                  handleCopy('tunnel-cmd', `sinf-tunnel http 8000 --subdomain aziz-demo --token ${generatedToken}`)
                }
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-white border border-zinc-200 rounded hover:bg-zinc-100 text-zinc-700"
              >
                {copiedId === 'tunnel-cmd' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedId === 'tunnel-cmd' ? 'Tersalin' : 'Copy'}
              </button>
            </div>
          </div>

          <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold text-zinc-500 uppercase">
                  <th className="py-3 px-4">Public URL</th>
                  <th className="py-3 px-4">Target Lokal</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                <tr>
                  <td className="py-3 px-4 font-mono text-zinc-900">https://aziz-demo.tunnel.sinflab.my.id</td>
                  <td className="py-3 px-4 font-mono text-zinc-600">localhost:8000</td>
                  <td className="py-3 px-4">
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] bg-zinc-100 border border-zinc-200 text-zinc-700">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                      Active
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button className="text-xs text-red-600 hover:underline font-medium">Putuskan</button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL: KELOLA SSH KEYS */}
      {showKeyModal && (
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center p-4 z-50">
          <div className="bg-white border border-zinc-200 rounded-xl max-w-lg w-full p-5 shadow-lg">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 mb-4">
              <h3 className="text-sm font-semibold text-zinc-900">Kelola Public SSH Keys</h3>
              <button onClick={() => setShowKeyModal(false)} className="text-zinc-400 hover:text-zinc-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 mb-4 text-xs">
              <div className="p-3 bg-zinc-50 border border-zinc-200 rounded-lg flex items-center justify-between">
                <div>
                  <div className="font-medium text-zinc-900">thinkstation-wsl2 (ed25519)</div>
                  <div className="font-mono text-[11px] text-zinc-500">SHA256:9xK2pL...mQ8vR</div>
                </div>
                <button className="text-red-600 hover:underline text-[11px]">Hapus</button>
              </div>
              <div className="p-3 bg-zinc-50 border border-zinc-200 rounded-lg flex items-center justify-between">
                <div>
                  <div className="font-medium text-zinc-900">laptop-ubuntu (ed25519)</div>
                  <div className="font-mono text-[11px] text-zinc-500">SHA256:4wP9tZ...nB1cX</div>
                </div>
                <button className="text-red-600 hover:underline text-[11px]">Hapus</button>
              </div>
            </div>
            <div className="space-y-2">
              <label className="block text-xs font-medium text-zinc-700">Tambah Public Key Baru</label>
              <textarea
                rows={3}
                placeholder="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI..."
                className="w-full p-2.5 text-xs font-mono border border-zinc-200 rounded-lg focus:outline-none focus:border-zinc-400"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => setShowKeyModal(false)}
                  className="px-3 py-1.5 text-xs border border-zinc-200 rounded-lg text-zinc-600 hover:bg-zinc-50"
                >
                  Tutup
                </button>
                <button className="px-3.5 py-1.5 text-xs bg-zinc-900 text-white rounded-lg hover:bg-zinc-800">
                  Simpan Key
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: EPHEMERAL TOKEN */}
      {showTokenModal && (
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center p-4 z-50">
          <div className="bg-white border border-zinc-200 rounded-xl max-w-md w-full p-5 shadow-lg">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 mb-4">
              <h3 className="text-sm font-semibold text-zinc-900">Ephemeral Access Token</h3>
              <button onClick={() => setShowTokenModal(false)} className="text-zinc-400 hover:text-zinc-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-zinc-500 mb-3">
              Token sementara ini berlaku selama <strong>4 jam</strong> untuk autentikasi koneksi CLI Database, MinIO S3, dan Tunneling tanpa menggunakan password akun utama.
            </p>
            <div className="bg-zinc-50 border border-zinc-200 rounded-lg p-3 font-mono text-xs text-zinc-800 flex items-center justify-between gap-2 mb-4">
              <span className="truncate">{generatedToken}</span>
              <button
                onClick={() => handleCopy('modal-token', generatedToken)}
                className="shrink-0 inline-flex items-center gap-1 px-2 py-1 text-xs bg-white border border-zinc-200 rounded hover:bg-zinc-100"
              >
                {copiedId === 'modal-token' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedId === 'modal-token' ? 'Tersalin' : 'Copy'}
              </button>
            </div>
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> Auto-revoke dalam 4 jam
              </span>
              <button
                onClick={regenerateToken}
                className="text-zinc-800 font-medium hover:underline inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" /> Rotate Token
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}