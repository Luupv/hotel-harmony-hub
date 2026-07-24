// API Client for Self-Hosted Backend (Express.js/MySQL)
// Re-exports from db.ts for backward compatibility
export { 
  isSelfHosted, 
  getApiUrl, 
  getToken, 
  setToken, 
  removeToken, 
  getStoredUser, 
  setStoredUser,
  authApi,
  roomsApi,
  roomTypesApi,
  bookingsApi,
  motorbikesApi,
  usersApi,
  dashboardApi,
  reportsApi,
  icalApi
} from './db';
