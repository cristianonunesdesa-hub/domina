
import React, { useState, useEffect, useMemo } from 'react';
import { User, Cell, Point, Activity, AppState, LeaderboardEntry } from './types';
import { COLORS, CELL_AREA_M2, XP_PER_KM, XP_PER_SECTOR, GRID_SIZE } from './constants';
import { calculateDistance, getEnclosedCellIds, segmentsIntersect, getCellId } from './utils';
import { playVictorySound } from './utils/audio';
import { generateBattleReport } from './services/gemini';
import GameMap from './components/GameMap';
import ActivityOverlay from './components/ActivityOverlay';
import ConfettiEffect from './components/ConfettiEffect';
import Leaderboard from './components/Leaderboard';
import AvatarCustomizer from './components/AvatarCustomizer';
import { Trophy, User as UserIcon, Cpu, Zap, CheckCircle2, Radio } from 'lucide-react';

const CLOSE_LOOP_THRESHOLD_METERS = 35; 
const LEVEL_XP_STEP = 1000;

const MOCK_RIVALS: LeaderboardEntry[] = [
  { id: 'rival_1', nickname: 'PHANTOM_X', totalAreaM2: 15400, level: 12, color: '#EF4444', avatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=phantom&backgroundColor=ef4444' },
  { id: 'rival_2', nickname: 'CYBER_WOLF', totalAreaM2: 8900, level: 8, color: '#8B5CF6', avatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=wolf&backgroundColor=8b5cf6' },
  { id: 'rival_3', nickname: 'STRIKER', totalAreaM2: 22000, level: 15, color: '#F59E0B', avatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=striker&backgroundColor=f59e0b' },
];

const AnimatedNumber: React.FC<{ value: number; duration?: number }> = ({ value, duration = 1200 }) => {
  const [displayValue, setDisplayValue] = useState(0);
  useEffect(() => {
    let startTimestamp: number | null = null;
    const step = (timestamp: number) => {
      if (!startTimestamp) startTimestamp = timestamp;
      const progress = Math.min((timestamp - startTimestamp) / duration, 1);
      setDisplayValue(Math.floor(progress * value));
      if (progress < 1) window.requestAnimationFrame(step);
    };
    window.requestAnimationFrame(step);
  }, [value, duration]);
  return <>{displayValue}</>;
};

const App: React.FC = () => {
  const [view, setView] = useState<AppState>(AppState.LOGIN);
  const [userLocation, setUserLocation] = useState<Point | null>(null);
  const [isFinishing, setIsFinishing] = useState(false);
  const [showConfetti, setShowConfetti] = useState(false);
  
  const [isSimulating, setIsSimulating] = useState(false);
  const [isAutoSimulating, setIsAutoSimulating] = useState(false);
  const [simulationSpeed, setSimulationSpeed] = useState(15); 
  const [targetLocation, setTargetLocation] = useState<Point | null>(null);
  const [plannedRoute, setPlannedRoute] = useState<Point[]>([]);
  const [currentRouteIndex, setCurrentRouteIndex] = useState(0);
  
  const [user, setUser] = useState<User | null>(null);
  const [cells, setCells] = useState<Record<string, Cell>>({});
  const [currentActivity, setCurrentActivity] = useState<Activity | null>(null);
  const [summary, setSummary] = useState<{ report: string; activity: Activity; loopClosed: boolean; areaM2: number; areaNeutralizedM2: number; xpGained: number; newBadges: string[] } | null>(null);
  const [isLoopClosable, setIsLoopClosable] = useState(false);

  const [loginNickname, setLoginNickname] = useState('');
  const [loginColor, setLoginColor] = useState(COLORS.PRIMARY);

  // Gerador de territórios "Urbanos" que seguem o desenho de ruas e quadras
  const generateUrbanEnemyTerritories = (center: Point) => {
    const newCells: Record<string, Cell> = {};
    
    MOCK_RIVALS.forEach((rival, idx) => {
      // Cada rival domina 2-3 "setores urbanos" (retângulos que simulam quadras ou trechos de rua)
      for (let s = 0; s < 2; s++) {
        const angle = (idx * 120 + s * 45) * (Math.PI / 180);
        const dist = 0.0012 + (Math.random() * 0.001); 
        const sectorLat = center.lat + Math.cos(angle) * dist;
        const sectorLng = center.lng + Math.sin(angle) * dist;

        // Define se é uma quadra (bloco) ou um corredor (rua)
        const isCorridor = Math.random() > 0.5;
        const width = isCorridor ? 2 : 8; // 2 células para rua, 8 para quadra
        const height = isCorridor ? 15 : 8;

        for (let i = -Math.floor(height/2); i <= Math.floor(height/2); i++) {
          for (let j = -Math.floor(width/2); j <= Math.floor(width/2); j++) {
            // Adiciona variação para não ser um bloco perfeitamente sólido, simulando "controle parcial"
            if (Math.random() > 0.1) {
              const cLat = sectorLat + (i * GRID_SIZE);
              const cLng = sectorLng + (j * GRID_SIZE);
              const id = getCellId(cLat, cLng);
              newCells[id] = {
                id,
                ownerId: rival.id,
                ownerNickname: rival.nickname,
                bounds: [0, 0, 0, 0],
                updatedAt: Date.now(),
                defense: 1
              };
            }
          }
        }
      }
    });
    return newCells;
  };

  useEffect(() => {
    const savedUser = localStorage.getItem('domina_v9_user');
    const savedCells = localStorage.getItem('domina_v9_cells');
    if (savedUser) {
      setUser(JSON.parse(savedUser));
      setView(AppState.HOME);
    }
    if (savedCells) {
      setCells(JSON.parse(savedCells));
    } else {
      setCells(generateUrbanEnemyTerritories({ lat: -23.5505, lng: -46.6333, timestamp: Date.now() }));
    }
  }, []);

  useEffect(() => {
    if (user) localStorage.setItem('domina_v9_user', JSON.stringify(user));
    localStorage.setItem('domina_v9_cells', JSON.stringify(cells));
  }, [user, cells]);

  const handleLogin = () => {
    if (loginNickname.length < 3) return;
    const newUser: User = {
      id: `u_${Date.now()}`,
      nickname: loginNickname.toUpperCase(),
      color: loginColor,
      avatarUrl: `https://api.dicebear.com/7.x/bottts/svg?seed=${loginNickname}&backgroundColor=${loginColor.replace('#','')}`,
      cellsOwned: 0,
      totalAreaM2: 0,
      xp: 0,
      level: 1,
      badges: [],
      dailyStreak: 1
    };
    setUser(newUser);
    setView(AppState.HOME);
    if (userLocation) setCells(generateUrbanEnemyTerritories(userLocation));
  };

  useEffect(() => {
    if (isSimulating) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => setUserLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy, timestamp: pos.timestamp }),
      (err) => console.error(err),
      { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [isSimulating]);

  useEffect(() => {
    if (!userLocation && isSimulating) setUserLocation({ lat: -23.5505, lng: -46.6333, timestamp: Date.now() });
  }, [isSimulating]);

  const fetchRoute = async (start: Point, end: Point) => {
    setIsAutoSimulating(false);
    try {
      const url = `https://router.project-osrm.org/route/v1/foot/${start.lng},${start.lat};${end.lng},${end.lat}?overview=full&geometries=geojson`;
      const response = await fetch(url);
      const data = await response.json();
      if (data.routes?.length > 0) {
        setPlannedRoute(data.routes[0].geometry.coordinates.map((c: any) => ({ lng: c[0], lat: c[1], timestamp: Date.now() })));
        setCurrentRouteIndex(0);
        setIsAutoSimulating(true);
      }
    } catch (e) {
      setPlannedRoute([end]);
      setCurrentRouteIndex(0);
      setIsAutoSimulating(true);
    }
  };

  useEffect(() => {
    if (!isAutoSimulating || !userLocation || plannedRoute.length === 0 || !isSimulating) return;
    const interval = setInterval(() => {
      const target = plannedRoute[currentRouteIndex];
      if (!target) { setIsAutoSimulating(false); return; }
      const dist = calculateDistance(userLocation, target);
      if (dist < 1.0) {
        if (currentRouteIndex < plannedRoute.length - 1) setCurrentRouteIndex(prev => prev + 1);
        else setIsAutoSimulating(false);
        return;
      }
      const stepMeters = (simulationSpeed / 3.6) * 0.1;
      const ratio = Math.min(stepMeters / dist, 1);
      setUserLocation({
        lat: userLocation.lat + (target.lat - userLocation.lat) * ratio,
        lng: userLocation.lng + (target.lng - userLocation.lng) * ratio,
        timestamp: Date.now()
      });
    }, 100);
    return () => clearInterval(interval);
  }, [isAutoSimulating, userLocation, plannedRoute, currentRouteIndex, simulationSpeed, isSimulating]);

  useEffect(() => {
    if (view === AppState.ACTIVE && userLocation && currentActivity && !isFinishing && user) {
      const points = currentActivity.points;
      const lastPoint = points[points.length - 1];
      if (currentActivity.fullPath.length > 5) {
        setIsLoopClosable(calculateDistance(userLocation, currentActivity.fullPath[0]) < CLOSE_LOOP_THRESHOLD_METERS);
      }
      if (lastPoint) {
        const d = calculateDistance(lastPoint, userLocation);
        if (d > (isSimulating ? 0.3 : 0.6)) {
          const newPoints = [...points, userLocation];
          const newFullPath = [...currentActivity.fullPath, userLocation];
          if (newPoints.length > 5) {
            const pA = newPoints[newPoints.length - 2];
            const pB = newPoints[newPoints.length - 1];
            for (let i = 0; i < newPoints.length - 5; i++) {
              if (segmentsIntersect(pA, pB, newPoints[i], newPoints[i + 1])) {
                const enclosedIds = getEnclosedCellIds([...newPoints.slice(i), newPoints[i]]);
                if (enclosedIds.length > 0) {
                  const updatedCells = { ...cells };
                  enclosedIds.forEach(id => {
                    if (updatedCells[id] && updatedCells[id].ownerId !== user.id) currentActivity.stolenCellIds.add(id);
                    updatedCells[id] = { id, ownerId: user.id, ownerNickname: user.nickname, bounds: [0,0,0,0], updatedAt: Date.now(), defense: 1 };
                    currentActivity.capturedCellIds.add(id);
                  });
                  setCells(updatedCells);
                  setCurrentActivity({ ...currentActivity, points: [...newPoints.slice(0, i + 1), userLocation], fullPath: newFullPath, distanceMeters: currentActivity.distanceMeters + d });
                  if ('vibrate' in navigator) navigator.vibrate([80, 50, 80]);
                  return;
                }
              }
            }
          }
          setCurrentActivity({ ...currentActivity, points: newPoints, fullPath: newFullPath, distanceMeters: currentActivity.distanceMeters + d });
        }
      }
    }
  }, [userLocation, view, isFinishing]);

  const finishRun = async () => {
    if (!currentActivity || !userLocation || isFinishing || !user) return;
    setIsFinishing(true);
    await new Promise(resolve => setTimeout(resolve, 1500));
    const originalStart = currentActivity.fullPath[0];
    const loopClosed = calculateDistance(originalStart, userLocation) <= CLOSE_LOOP_THRESHOLD_METERS;
    let xpGained = Math.floor((currentActivity.distanceMeters / 1000) * XP_PER_KM);
    const finalCaptured = new Set(currentActivity.capturedCellIds);
    const finalStolen = new Set(currentActivity.stolenCellIds);
    const newCells = { ...cells };
    if (loopClosed) {
      getEnclosedCellIds([...currentActivity.points, userLocation, originalStart]).forEach(id => {
        if (newCells[id] && newCells[id].ownerId !== user.id) finalStolen.add(id);
        finalCaptured.add(id);
        newCells[id] = { id, ownerId: user.id, ownerNickname: user.nickname, bounds: [0,0,0,0], updatedAt: Date.now(), defense: 1 };
      });
      setCells(newCells);
    }
    xpGained += finalCaptured.size * XP_PER_SECTOR;
    xpGained += finalStolen.size * 5;
    const report = await generateBattleReport({ ...currentActivity, capturedCellIds: finalCaptured, stolenCellIds: finalStolen }, user.nickname);
    const cellsOwnedCount = (Object.values(newCells) as Cell[]).filter(c => c.ownerId === user.id).length;
    let newXp = user.xp + xpGained;
    let newLevel = user.level;
    while (newXp >= (newLevel * LEVEL_XP_STEP)) { newXp -= (newLevel * LEVEL_XP_STEP); newLevel++; }
    const updatedUser = { ...user, xp: newXp, level: newLevel, cellsOwned: cellsOwnedCount, totalAreaM2: cellsOwnedCount * CELL_AREA_M2 };
    setUser(updatedUser);
    setSummary({ report, activity: { ...currentActivity, capturedCellIds: finalCaptured, stolenCellIds: finalStolen }, loopClosed, areaM2: finalCaptured.size * CELL_AREA_M2, areaNeutralizedM2: finalStolen.size * CELL_AREA_M2, xpGained, newBadges: [] });
    setView(AppState.SUMMARY);
    setCurrentActivity(null);
    setIsFinishing(false);
    playVictorySound();
    setShowConfetti(true);
  };

  const startRun = () => {
    if (!userLocation) return;
    setCurrentActivity({ id: `act_${Date.now()}`, startTime: Date.now(), points: [userLocation], fullPath: [userLocation], capturedCellIds: new Set<string>(), stolenCellIds: new Set<string>(), distanceMeters: 0, isValid: true, strategicZonesEntered: 0 });
    setView(AppState.ACTIVE);
    setSummary(null);
    setShowConfetti(false);
  };

  const handleMapClick = (lat: number, lng: number) => {
    const point = { lat, lng, timestamp: Date.now() };
    setTargetLocation(point);
    if (isSimulating && userLocation) fetchRoute(userLocation, point);
  };

  const leaderboardEntries = useMemo(() => {
    if (!user) return MOCK_RIVALS;
    return [ ...MOCK_RIVALS, { id: user.id, nickname: user.nickname, totalAreaM2: user.totalAreaM2, level: user.level, color: user.color, avatarUrl: user.avatarUrl } ].sort((a,b) => b.totalAreaM2 - a.totalAreaM2);
  }, [user]);

  if (view === AppState.LOGIN || !user) {
    return (
      <div className="absolute inset-0 bg-black z-[200] flex flex-col items-center justify-center p-8 animate-in fade-in duration-1000">
        <div className="mb-12 text-center relative">
          <div className="w-16 h-16 bg-blue-600 rounded-2xl mx-auto mb-4 flex items-center justify-center shadow-[0_0_40px_rgba(37,99,235,0.4)] animate-pulse">
            <Radio size={32} className="text-white" />
          </div>
          <h1 className="text-5xl font-black italic tracking-tighter uppercase leading-none">DOMINA</h1>
          <p className="text-[10px] font-black text-blue-500 tracking-[0.4em] mt-2 opacity-80 uppercase">Terminal de Alistamento</p>
        </div>
        <div className="w-full max-w-xs space-y-6">
          <div className="space-y-2">
            <label className="text-[9px] font-black uppercase text-gray-500 tracking-widest ml-1">Código de Agente (Nickname)</label>
            <input type="text" maxLength={12} placeholder="EX: COMANDANTE_X" className="w-full bg-white/5 border border-white/10 rounded-2xl px-6 py-4 font-black uppercase tracking-widest focus:outline-none focus:border-blue-500 transition-all text-center italic" value={loginNickname} onChange={(e) => setLoginNickname(e.target.value)} />
          </div>
          <div className="space-y-2">
            <label className="text-[9px] font-black uppercase text-gray-500 tracking-widest ml-1">Assinatura Visual (Cor Tática)</label>
            <div className="flex justify-between gap-3">
              {[COLORS.PRIMARY, '#EF4444', '#8B5CF6', '#F59E0B', '#10B981'].map(color => (
                <button key={color} onClick={() => setLoginColor(color)} className={`w-10 h-10 rounded-full border-2 transition-all ${loginColor === color ? 'border-white scale-110 shadow-[0_0_15px_rgba(255,255,255,0.3)]' : 'border-transparent opacity-40 hover:opacity-100'}`} style={{ backgroundColor: color }} />
              ))}
            </div>
          </div>
          <button onClick={handleLogin} disabled={loginNickname.length < 3} className="w-full bg-white text-black py-5 rounded-3xl font-black uppercase italic tracking-tighter text-xl shadow-2xl active:scale-95 transition-all disabled:opacity-20 flex items-center justify-center gap-3"> VINCULAR AGENTE <CheckCircle2 size={24} /> </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden font-sans select-none bg-black text-white">
      {showConfetti && <ConfettiEffect />}
      {view === AppState.LEADERBOARD && (
        <Leaderboard entries={leaderboardEntries} currentUserId={user.id} onBack={() => setView(AppState.HOME)} />
      )}
      {view === AppState.PROFILE && (
        <AvatarCustomizer currentAvatar={user.avatarUrl} userColor={user.color} onBack={() => setView(AppState.HOME)} onSave={(url) => { setUser({ ...user, avatarUrl: url }); setView(AppState.HOME); }} />
      )}

      <div className={`absolute inset-0 z-0 transition-all duration-1000 ${[AppState.SUMMARY, AppState.PROFILE, AppState.LEADERBOARD].includes(view) ? 'opacity-20 brightness-[0.2]' : isFinishing ? 'opacity-30 brightness-[0.3]' : 'opacity-100'}`}>
        <GameMap userLocation={userLocation} cells={cells} users={{ [user.id]: user, 'rival_1': MOCK_RIVALS[0], 'rival_2': MOCK_RIVALS[1], 'rival_3': MOCK_RIVALS[2] }} activeUserId={user.id} currentPath={currentActivity?.fullPath || []} activeTrail={currentActivity?.points || []} showLoopPreview={isLoopClosable || isFinishing} onMapClick={handleMapClick} targetLocation={targetLocation} plannedRoute={plannedRoute} originalStartPoint={currentActivity?.fullPath[0]} />
      </div>

      {(view !== AppState.SUMMARY && view !== AppState.LOGIN && view !== AppState.PROFILE) && (
        <div className="absolute top-12 right-6 z-50 flex flex-col items-end gap-3 pointer-events-none">
          <button onClick={() => { setIsSimulating(!isSimulating); if (isSimulating) setIsAutoSimulating(false); }} className={`p-3 rounded-2xl border flex items-center justify-center transition-all shadow-2xl pointer-events-auto ${isSimulating ? 'bg-blue-600 border-blue-400 text-white' : 'bg-black/60 border-white/10 text-white/40'}`}> <Cpu size={22} /> </button>
          {isSimulating && (
            <div className="bg-black/80 backdrop-blur-xl border border-white/10 p-4 rounded-3xl shadow-2xl flex flex-col gap-4 w-48 pointer-events-auto">
               <div className="flex flex-col gap-1">
                  <input type="range" min="2" max="60" value={simulationSpeed} onChange={(e) => setSimulationSpeed(parseInt(e.target.value))} className="w-full accent-blue-500 h-6" />
                  <span className="text-[10px] text-center font-mono text-emerald-400">{simulationSpeed} KM/H</span>
               </div>
            </div>
          )}
        </div>
      )}

      {view === AppState.HOME && (
        <div className="absolute inset-0 z-10 flex flex-col justify-between p-6 pointer-events-none">
          <div className="flex justify-between items-start w-full pointer-events-auto mt-6">
            <button onClick={() => setView(AppState.PROFILE)} className="bg-gray-950/90 backdrop-blur-2xl px-4 py-3 rounded-2xl border border-white/10 shadow-2xl flex items-center gap-3 active:scale-95 transition-all">
              <div className="w-10 h-10 rounded-xl bg-gray-800 border border-white/10 overflow-hidden flex items-center justify-center">
                {user.avatarUrl ? <img src={user.avatarUrl} className="w-full h-full object-cover" /> : <UserIcon size={20} />}
              </div>
              <div>
                <div className="text-[9px] font-black text-blue-500 uppercase leading-none">Agente {user.nickname}</div>
                <div className="text-[12px] font-black italic mt-1">NÍVEL {user.level}</div>
              </div>
            </button>
            <button onClick={() => setView(AppState.LEADERBOARD)} className="bg-gray-950/90 backdrop-blur-2xl px-4 py-3 rounded-2xl border border-white/10 shadow-2xl flex items-center gap-2 group active:scale-95 transition-all"> <Trophy size={16} className="text-yellow-500 group-hover:animate-bounce" /> <div className="text-[10px] font-black uppercase tracking-tighter">Ranking</div> </button>
          </div>
          <div className="flex flex-col items-center gap-6 pointer-events-auto mb-12">
            <button onClick={startRun} disabled={!userLocation} className="px-12 h-20 bg-blue-600 rounded-[32px] shadow-[0_20px_60px_rgba(37,99,235,0.5)] active:scale-95 flex items-center justify-center gap-4 text-white"> <Zap size={28} className="fill-white" /> <span className="font-black text-2xl uppercase tracking-tighter italic">INICIAR CONQUISTA</span> </button>
          </div>
        </div>
      )}

      {view === AppState.ACTIVE && currentActivity && ( <ActivityOverlay activity={currentActivity} onStop={finishRun} isFinishing={isFinishing} /> )}

      {view === AppState.SUMMARY && summary && (
        <div className="absolute inset-0 bg-black/95 z-[150] flex flex-col items-center justify-center p-8 pointer-events-auto overflow-y-auto animate-in fade-in duration-500">
          <div className="relative mb-6 w-24 h-24">
             <div className="absolute inset-0 bg-blue-600/30 rounded-full blur-2xl animate-pulse"></div>
             <img src={user.avatarUrl} className="relative w-full h-full rounded-full border-2 border-blue-500 shadow-2xl" />
          </div>
          <h2 className="text-[40px] font-black uppercase italic leading-[0.8] tracking-tighter text-white text-center mb-6">INCURSÃO<br/>FINALIZADA</h2>
          <div className="grid grid-cols-2 gap-3 w-full max-w-md mb-6">
             <div className="bg-white/[0.04] p-4 rounded-[24px] border border-white/10 flex flex-col items-center justify-center"> <div className="text-[9px] font-bold text-gray-500 uppercase mb-1">Área Conquistada</div> <div className="text-xl font-black italic tracking-tighter">{(summary.areaM2).toLocaleString('pt-BR')} m²</div> </div>
             <div className="bg-white/[0.04] p-4 rounded-[24px] border border-white/10 flex flex-col items-center justify-center"> <div className="text-[9px] font-bold text-gray-500 uppercase mb-1">Área Sabotada</div> <div className="text-xl font-black italic text-red-500 tracking-tighter">{(summary.areaNeutralizedM2).toLocaleString('pt-BR')} m²</div> </div>
             <div className="bg-white/[0.04] p-4 rounded-[24px] border border-white/10 flex flex-col items-center justify-center col-span-2"> <div className="text-[9px] font-bold text-gray-500 uppercase mb-1">Ganho Tático</div> <div className="text-3xl font-black italic text-emerald-400 tracking-tighter">+<AnimatedNumber value={summary.xpGained} /> XP</div> </div>
          </div>
          <div className="bg-white/[0.02] border border-white/5 p-5 rounded-[24px] max-w-sm mb-10"> <p className="italic text-gray-300 text-xs text-center leading-relaxed"> "{summary.report}" </p> </div>
          <button className="w-full max-w-sm bg-blue-600 hover:bg-blue-500 py-5 rounded-[28px] font-black text-lg uppercase italic shadow-[0_15px_40px_rgba(37,99,235,0.4)] active:scale-95 transition-all" onClick={() => { setView(AppState.HOME); setShowConfetti(false); }}> VOLTAR AO QG </button>
        </div>
      )}
    </div>
  );
};

export default App;
