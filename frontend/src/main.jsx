import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.jsx';
import {registerWorker} from './push.js';
import './styles.css';
createRoot(document.getElementById('root')).render(<App/>);
registerWorker().catch(e=>console.warn('Service worker could not register:',e.message));
