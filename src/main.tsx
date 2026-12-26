import { createRoot } from 'react-dom/client';
import Admin from './Admin.tsx';
import Checkout from './Checkout.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(location.pathname === '/admin' ? <Admin /> : <Checkout />);
