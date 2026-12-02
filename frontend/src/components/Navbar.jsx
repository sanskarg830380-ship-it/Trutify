import React, { useEffect, useState } from 'react';
import { ShieldCheck, Activity, Database, Server, RefreshCw, History } from 'lucide-react';
import { getHealth } from '../services/api';

export default function Navbar({ activeTab, setActiveTab }) {
  const [health, setHealth] = useState(null);
  const [loadingHealth, setLoadingHealth] = useState(false);

  const fetchStatus = async () => {
    try {
      setLoadingHealth(true);
      const res = await getHealth();
      setHealth(res.data);
    } catch {
      setHealth({ status: 'offline' });
    } finally {
      setLoadingHealth(false);
    }
  };

  useEffect(() => {
    fetchStatus();
    const interval = setInterval(fetchStatus, 30000);
    return () => clearInterval(interval);
  }, []);

  const isHealthy = health?.status === 'healthy';
  const pyHealthy = health?.dependencies?.pythonVerificationService?.status === 'healthy';
  const dbConnected = health?.dependencies?.database?.status === 'connected';

  return (
    <header className="site-nav sticky top-0 z-50">
      <div className="site-nav-inner max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          className="brand-button"
          onClick={() => setActiveTab('verify')}
          aria-label="Trutify home"
        >
          <span className="brand-mark"><ShieldCheck className="w-5 h-5" /></span>
          <span className="brand-copy">
            <span className="brand-name">Trutify<span className="brand-period">.</span></span>
            <span className="brand-tagline">Independent verification</span>
          </span>
        </button>

        {/* Navigation Tabs */}
        <nav className="nav-switch" aria-label="Main navigation">
          <button
            type="button"
            onClick={() => setActiveTab('verify')}
            aria-current={activeTab === 'verify' ? 'page' : undefined}
            className={`nav-tab ${activeTab === 'verify' ? 'is-active' : ''}`}
          >
            <ShieldCheck className="w-4 h-4" /><span>Verify</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            aria-current={activeTab === 'history' ? 'page' : undefined}
            className={`nav-tab ${activeTab === 'history' ? 'is-active' : ''}`}
          >
            <History className="w-4 h-4" /><span>Archive</span>
          </button>
        </nav>

        {/* Microservices Health Status Pill */}
        <div className="service-status hidden md:flex items-center space-x-3 bg-slate-950/60 border border-slate-800 px-3.5 py-1.5 rounded-xl text-xs">
          {/* Node Gateway */}
          <div className="flex items-center space-x-1.5" title="Node.js Gateway :5000">
            <Server className="w-3.5 h-3.5 text-slate-400" />
            <span className={`w-2 h-2 rounded-full ${isHealthy ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`} />
            <span className="text-slate-300 font-mono">Node</span>
          </div>

          <span className="text-slate-700">|</span>

          {/* Python Service */}
          <div className="flex items-center space-x-1.5" title="Python FastAPI Reasoning Engine :8000">
            <Activity className="w-3.5 h-3.5 text-slate-400" />
            <span className={`w-2 h-2 rounded-full ${pyHealthy ? 'bg-emerald-500' : 'bg-amber-500'}`} />
            <span className="text-slate-300 font-mono">PyEngine</span>
          </div>

          <span className="text-slate-700">|</span>

          {/* MongoDB */}
          <div className="flex items-center space-x-1.5" title="MongoDB Atlas Persistence">
            <Database className="w-3.5 h-3.5 text-slate-400" />
            <span className={`w-2 h-2 rounded-full ${dbConnected ? 'bg-emerald-500' : 'bg-slate-600'}`} />
            <span className="text-slate-300 font-mono">Atlas</span>
          </div>

          <button
            onClick={fetchStatus}
            disabled={loadingHealth}
            title="Refresh Service Status"
            className="text-slate-400 hover:text-sky-400 transition-colors ml-1"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingHealth ? 'animate-spin text-sky-400' : ''}`} />
          </button>
        </div>
      </div>
    </header>
  );
}
