
import React, { useState, useEffect } from 'react';
import { MENU_ITEMS } from '../constants';
import type { Page, MenuItem, User } from '../types';
import { ChevronDownIcon, XCircleIcon, MoonIcon, SunIcon } from '../assets/icons';
import Logo from './Logo';

interface SidebarProps {
  currentPage: Page;
  setCurrentPage: (page: Page) => void;
  isSidebarOpen: boolean;
  setSidebarOpen: (isOpen: boolean) => void;
  currentUser: User;
  userPermissions: string[];
  onLogout: () => void;
  onToggleDarkMode?: () => void;
  onToggleNavLayout?: () => void;
  companyLogo?: string | null;
}

const filterMenuTree = (
  items: MenuItem[],
  userPermissions: string[],
  isAdmin: boolean,
): MenuItem[] => {
  return items
    .filter((item) => !item.hidden)
    .map((item) => {
      if (item.children) {
        const allowedChildren = filterMenuTree(item.children, userPermissions, isAdmin);
        if (allowedChildren.length > 0) {
          return { ...item, children: allowedChildren };
        }
        return null;
      }
      return isAdmin || userPermissions.includes(item.id as string) || item.id === 'DASHBOARD'
        ? item
        : null;
    })
    .filter((item): item is MenuItem => item !== null);
};

const containsPage = (item: MenuItem, page: Page): boolean => {
  if (item.id === page) return true;
  if (item.children) {
    return item.children.some((child) => containsPage(child, page));
  }
  return false;
};

const Sidebar: React.FC<SidebarProps> = ({ 
  currentPage, 
  setCurrentPage, 
  isSidebarOpen, 
  setSidebarOpen, 
  currentUser, 
  userPermissions,
  onLogout,
  onToggleDarkMode,
  onToggleNavLayout,
  companyLogo
}) => {
  const [openSubMenu, setOpenSubMenu] = useState<string | null>(null);
  const [openNestedSubMenu, setOpenNestedSubMenu] = useState<string | null>(null);

  // Filtra itens de menu permitidos recursivamente (ocultando itens marcados como hidden)
  const filteredMenuItems = React.useMemo(() => {
    const isAdmin = userPermissions.includes('ALL');
    return filterMenuTree(MENU_ITEMS, userPermissions, isAdmin);
  }, [userPermissions]);

  useEffect(() => {
    const parent = filteredMenuItems.find(
      (item) => item.children && containsPage(item, currentPage),
    );
    setOpenSubMenu(parent ? parent.id : null);

    const nestedParent = parent?.children?.find(
      (child) => child.children && containsPage(child, currentPage),
    );
    setOpenNestedSubMenu(nestedParent ? nestedParent.id : null);
  }, [currentPage, filteredMenuItems]);

  useEffect(() => {
    if (openSubMenu) {
      setTimeout(() => {
        const idStr = `menu-group-${openSubMenu}`;
        const activeElement = document.getElementById(idStr);
        if (activeElement) {
          activeElement.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }, 150);
    }
  }, [openSubMenu]);

  const handleNavigation = (page: Page) => {
    setCurrentPage(page);
    if (window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  };

  const toggleSubMenu = (id: string) => {
    setOpenSubMenu(openSubMenu === id ? null : id);
  };

  const toggleNestedSubMenu = (id: string) => {
    setOpenNestedSubMenu(openNestedSubMenu === id ? null : id);
  };

  const isSubMenuActive = (item: MenuItem) => {
    return item.children ? containsPage(item, currentPage) : false;
  };

  return (
    <>
      {isSidebarOpen && (
        <div 
            className="fixed inset-0 bg-black bg-opacity-50 z-20 md:hidden print:hidden"
            onClick={() => setSidebarOpen(false)}
        ></div>
      )}

      <aside className={`fixed md:relative inset-y-0 left-0 bg-gray-900 text-gray-300 w-52 space-y-2 py-4 px-2 transform ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0 transition-transform duration-300 ease-in-out z-30 flex flex-col flex-shrink-0 border-r border-gray-800 text-xs print:hidden`}>
        <div className="px-2.5 mb-2 mt-0.5 flex justify-center md:justify-start min-h-[36px]">
          <a href="#" onClick={(e) => { e.preventDefault(); setCurrentPage('DASHBOARD'); }} className="flex items-center">
            <Logo variant="light" customLogo={companyLogo} className="scale-90 origin-left" />
          </a>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto custom-scrollbar">
          {filteredMenuItems.map((item) => (
            item.children && item.children.length > 0 ? (
              <div key={item.id} id={`menu-group-${item.id}`}>
                <button
                  onClick={() => toggleSubMenu(item.id)}
                  className={`w-full flex items-center justify-between gap-1.5 py-1.5 px-2.5 rounded-md transition duration-200 hover:bg-gray-800 hover:text-white ${
                    isSubMenuActive(item) ? 'text-white bg-gray-800' : 'text-gray-400'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <item.icon className="w-4 h-4 opacity-80 shrink-0" />
                    <span className="font-medium text-xs whitespace-nowrap truncate">{item.label}</span>
                  </div>
                  <ChevronDownIcon className={`w-3 h-3 shrink-0 transition-transform duration-200 ${openSubMenu === item.id ? 'rotate-180' : ''}`} />
                </button>
                {openSubMenu === item.id && (
                  <div className="pl-7 mt-0.5 space-y-0.5">
                    {item.children.map(child => {
                      const hasNestedChildren = !!(child.children && child.children.length > 0);
                      if (hasNestedChildren) {
                        const nestedActive = containsPage(child, currentPage);
                        const isNestedOpen = openNestedSubMenu === child.id;
                        return (
                          <div key={child.id} className="pt-0.5">
                            <button
                              type="button"
                              onClick={() => toggleNestedSubMenu(child.id)}
                              className={`w-full flex items-center justify-between gap-1.5 py-1 px-2.5 rounded-md transition duration-200 hover:bg-gray-800/70 hover:text-white text-[11px] font-medium ${
                                nestedActive ? 'text-white bg-gray-800/60' : 'text-gray-400'
                              }`}
                            >
                              <span className="truncate">{child.label}</span>
                              <ChevronDownIcon
                                className={`w-2.5 h-2.5 shrink-0 transition-transform duration-200 ${
                                  isNestedOpen ? 'rotate-180' : ''
                                }`}
                              />
                            </button>
                            {isNestedOpen && (
                              <div className="ml-2.5 pl-2.5 mt-0.5 space-y-0.5 border-l border-gray-800">
                                {child.children!.map(grandChild => (
                                  <a
                                    key={grandChild.id}
                                    href="#"
                                    onClick={(e) => {
                                      e.preventDefault();
                                      handleNavigation(grandChild.id as Page);
                                    }}
                                    className={`block py-1 px-2 rounded-md transition duration-200 hover:text-white text-[11px] font-medium truncate ${
                                      currentPage === grandChild.id ? 'text-indigo-400' : 'text-gray-500'
                                    }`}
                                  >
                                    {grandChild.label}
                                  </a>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      }

                      return (
                        <a
                          key={child.id}
                          href="#"
                          onClick={(e) => {
                            e.preventDefault();
                            handleNavigation(child.id as Page);
                          }}
                          className={`block py-1 px-2.5 rounded-md transition duration-200 hover:text-white text-[11px] font-medium truncate ${
                            currentPage === child.id ? 'text-indigo-400' : 'text-gray-500'
                          }`}
                        >
                          {child.label}
                        </a>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <a
                key={item.id}
                href="#"
                onClick={(e) => {
                  e.preventDefault();
                  handleNavigation(item.id as Page);
                }}
                className={`flex items-center gap-2.5 py-1.5 px-2.5 rounded-md transition duration-200 hover:bg-gray-800 hover:text-white ${
                  currentPage === item.id ? 'bg-gray-800 text-white' : 'text-gray-400'
                }`}
              >
                <item.icon className="w-4 h-4 opacity-80 shrink-0" />
                <span className="font-medium text-xs whitespace-nowrap truncate">{item.label}</span>
              </a>
            )
          ))}
        </nav>
        
        <div className="px-2 pt-2.5 pb-1 mt-auto border-t border-gray-800 space-y-1 flex-shrink-0">
             <div className="flex items-center space-x-2.5 pb-1 px-0.5">
                 <div className="w-7 h-7 rounded-full bg-indigo-600 flex items-center justify-center overflow-hidden flex-shrink-0">
                    {currentUser.avatar ? 
                        <img src={currentUser.avatar} alt="Avatar" className="w-full h-full object-cover" /> :
                        <span className="text-white font-bold text-[10px]">{currentUser.name.substring(0, 2).toUpperCase()}</span>
                    }
                 </div>
                 <div className="overflow-hidden flex-1">
                     <p className="font-semibold text-white text-[11px] truncate">{currentUser.name}</p>
                     <p className="text-[10px] text-gray-500 truncate">{currentUser.email}</p>
                 </div>
             </div>

             {onToggleDarkMode && (
               <button
                 type="button"
                 onClick={onToggleDarkMode}
                 aria-pressed={!!currentUser.darkMode}
                 className="w-full flex items-center justify-between py-1 px-2 rounded-lg text-gray-400 hover:bg-gray-800/60 hover:text-gray-200 transition-all"
               >
                 <span className="flex items-center gap-2 text-[11px] font-medium">
                   {currentUser.darkMode ? (
                     <SunIcon className="w-3.5 h-3.5 text-amber-400/80" />
                   ) : (
                     <MoonIcon className="w-3.5 h-3.5 text-gray-500" />
                   )}
                   Modo Noturno
                 </span>
                 <span
                   className={`inline-flex h-3.5 w-6 items-center rounded-full p-0.5 transition-colors ${
                     currentUser.darkMode ? 'bg-indigo-500/80' : 'bg-gray-700/80'
                   }`}
                 >
                   <span
                     className={`h-2.5 w-2.5 rounded-full bg-gray-300 transition-transform ${
                       currentUser.darkMode ? 'translate-x-2.5 bg-white' : 'translate-x-0'
                     }`}
                   />
                 </span>
               </button>
             )}

             {onToggleNavLayout && (
               <button
                 type="button"
                 onClick={onToggleNavLayout}
                 className="w-full flex items-center gap-2 py-1 px-2 rounded-lg text-[11px] font-medium text-gray-400 hover:bg-gray-800/60 hover:text-gray-200 transition-all"
               >
                 <svg
                   className="w-3.5 h-3.5 text-gray-500"
                   fill="none"
                   stroke="currentColor"
                   viewBox="0 0 24 24"
                 >
                   <path
                     strokeLinecap="round"
                     strokeLinejoin="round"
                     strokeWidth="2"
                     d="M4 5a1 1 0 011-1h14a1 1 0 011 1v3a1 1 0 01-1 1H5a1 1 0 01-1-1V5zm0 8a1 1 0 011-1h14a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6z"
                   />
                 </svg>
                 Menu Horizontal
               </button>
             )}

             <button 
                onClick={onLogout}
                className="w-full flex items-center gap-2 py-1 px-2 text-[11px] font-black text-red-500 hover:bg-red-500/10 rounded-lg transition-all"
             >
                <XCircleIcon className="w-3.5 h-3.5" />
                Sair do Sistema
             </button>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
