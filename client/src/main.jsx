import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './fonts.css';
import './styles.css';
import { applyTheme, getTheme } from './theme';

applyTheme(getTheme());

createRoot(document.getElementById('root')).render(<App />);
