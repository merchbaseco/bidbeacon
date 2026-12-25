import { createBrowserRouter, createRoutesFromElements, Route } from 'react-router';
import { RootRoute } from './layout';
import { IndexRoute } from './routes/index';

export const router = createBrowserRouter(
    createRoutesFromElements(
        <Route element={<RootRoute />} path="/">
            <Route element={<IndexRoute />} index />
        </Route>
    )
);
