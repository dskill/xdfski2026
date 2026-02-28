import { useState, useEffect } from 'react';
import HostPage from './pages/HostPage';
import ControllerPage from './pages/ControllerPage';
import JoinPage from './pages/JoinPage';

type Route = 'home' | 'host' | 'join' | 'controller';

interface RouteState {
  route: Route;
  roomCode: string;
  testMode: boolean;
}

function getRoute(): RouteState {
  const hash = window.location.hash.slice(1); // remove #
  const [path, queryString] = hash.split('?');
  const query = new URLSearchParams(queryString || '');
  const testMode = query.get('test') === '1' || query.get('mode') === 'test';

  if (path === '/host') return { route: 'host', roomCode: '', testMode };
  if (hash.startsWith('/join/')) return { route: 'join', roomCode: hash.slice(6) };
  if (hash.startsWith('/join')) return { route: 'join', roomCode: '' , testMode: false};
  if (hash.startsWith('/play/')) return { route: 'controller', roomCode: hash.slice(6) };
  return { route: 'home', roomCode: '', testMode: false };
}

export default function App() {
  const [{ route, roomCode, testMode }, setRouteState] = useState(getRoute);

  useEffect(() => {
    const handler = () => setRouteState(getRoute());
    window.addEventListener('hashchange', handler);
    return () => window.removeEventListener('hashchange', handler);
  }, []);

  switch (route) {
    case 'host':
      return <HostPage testMode={testMode} />;
    case 'join':
      return <JoinPage initialRoomCode={roomCode} />;
    case 'controller':
      return <ControllerPage roomCode={roomCode} />;
    default:
      return (
        <div className="flex flex-col items-center justify-center h-full gap-8 p-8">
          <h1 className="text-5xl font-bold text-cyan-400">X Unofficial DF Ski Trip 2026</h1>
          <p className="text-lg text-cyan-200/50 italic">SkiFree-style multiplayer downhill</p>
          <div className="flex flex-col gap-4 w-64">
            <a
              href="#/host"
              className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold py-4 px-8 rounded-xl text-center text-lg transition-colors"
            >
              Host Game (TV)
            </a>
            <a
              href="#/host?mode=test"
              className="bg-cyan-700 hover:bg-cyan-600 text-white font-bold py-4 px-8 rounded-xl text-center text-lg transition-colors"
            >
              Test Host (Instant)
            </a>
            <a
              href="#/join"
              className="bg-purple-600 hover:bg-purple-500 text-white font-bold py-4 px-8 rounded-xl text-center text-lg transition-colors"
            >
              Join Game (Phone)
            </a>
          </div>
        </div>
      );
  }
}
