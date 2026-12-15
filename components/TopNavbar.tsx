import React, { useState, useEffect, useRef, useMemo } from 'react';
import { MENU_ITEMS } from '../constants';
import type { Page, MenuItem, User } from '../types';
import { ChevronDownIcon, XCircleIcon, MoonIcon, SunIcon } from '../assets/icons';
import Logo from './Logo';

interface TopNavbarProps {
  currentPage: Page;
  setCurrentPage: (page: Page) => void;
  currentUser: User;
  userPermissions: string[];
  onLogout: () => void;
  onToggleDarkMode: () => void;
  onToggleNavLayout: () => void;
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
        const allowedChildren = filterMenuTree(
          item.children,
          userPermissions,
          isAdmin,
        );
        if (allowedChildren.length > 0) {
          return { ...item, children: allowedChildren };
        }
        return null;
      }
      return isAdmin ||
        userPermissions.includes(item.id as string) ||
        item.id === 'DASHBOARD'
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

const TopNavbar: React.FC<TopNavbarProps> = ({
  currentPage,
  setCurrentPage,
  currentUser,
  userPermissions,
  onLogout,
  onToggleDarkMode,
  onToggleNavLayout,
  companyLogo,
}) => {
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);
  const [openNestedDropdown, setOpenNestedDropdown] = useState<string | null>(null);
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [openMobileGroup, setOpenMobileGroup] = useState<string | null>(null);
  const [openMobileNestedGroup, setOpenMobileNestedGroup] = useState<string | null>(null);

  const navRef = useRef<HTMLDivElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);

  const filteredMenuItems = useMemo(() => {
    const isAdmin = userPermissions.includes('ALL');
    return filterMenuTree(MENU_ITEMS, userPermissions, isAdmin);
  }, [userPermissions]);

  useEffect(() => {
    const parent = filteredMenuItems.find(
      (item) => item.children && containsPage(item, currentPage),
    );
    if (parent) {
      setOpenMobileGroup(parent.id);
      const nestedParent = parent.children?.find(
        (child) => child.children && containsPage(child, currentPage),
      );
      setOpenMobileNestedGroup(nestedParent ? nestedParent.id : null);
    }
  }, [currentPage, filteredMenuItems]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(event.target as Node)) {
        setOpenDropdown(null);
        setOpenNestedDropdown(null);
      }
      if (
        accountRef.current &&
        !accountRef.current.contains(event.target as Node)
      ) {
        setIsAccountOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenDropdown(null);
        setOpenNestedDropdown(null);
        setIsAccountOpen(false);
        setIsMobileMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleNavigate = (page: Page) => {
    setCurrentPage(page);
    setOpenDropdown(null);
    setOpenNestedDropdown(null);
    setIsAccountOpen(false);
    setIsMobileMenuOpen(false);
  };

  const handleToggleDesktopDropdown = (item: MenuItem) => {
    if (openDropdown === item.id) {
      setOpenDropdown(null);
      setOpenNestedDropdown(null);
      return;
    }
    setOpenDropdown(item.id);
    const activeNested = item.children?.find(
      (child) => child.children && containsPage(child, currentPage),
    );
    setOpenNestedDropdown(activeNested ? activeNested.id : null);
  };

  const isGroupActive = (item: MenuItem) => {
    return containsPage(item, currentPage);
  };

  const firstName = (currentUser.name || 'Usuário').split(' ')[0];

  return (
    <>
      <header className="sticky top-0 z-40 h-14 bg-gray-900 text-gray-300 border-b border-gray-800 print:hidden flex-shrink-0">
        <div className="h-full px-3 sm:px-5 flex items-center gap-3">
          {/* Left: Mobile Drawer Trigger + Brand */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              aria-label="Abrir menu de navegação"
              className="xl:hidden p-2 -ml-1 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
            >
              <svg
                className="w-5 h-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M4 6h16M4 12h16M4 18h16"
                />
              </svg>
            </button>

            <a
              href="#"
              onClick={(e) => {
                e.preventDefault();
                handleNavigate('DASHBOARD');
              }}
              className="flex items-center shrink-0"
            >
              <Logo
                variant="light"
                customLogo={companyLogo}
                className="scale-90 origin-left"
              />
            </a>
          </div>

          {/* Left-aligned Compact Single-Row Desktop Navigation */}
          <nav
            ref={navRef}
            aria-label="Navegação principal"
            className="hidden xl:flex items-center gap-0.5 pl-3 ml-1 border-l border-gray-800 min-w-0"
          >
            {filteredMenuItems.map((item, idx) => {
              const active = isGroupActive(item);
              const hasChildren = !!(item.children && item.children.length > 0);
              const isOpen = openDropdown === item.id;
              const alignRight = idx >= filteredMenuItems.length - 2;

              if (!hasChildren) {
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id as Page)}
                    className={`relative px-2 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'text-white bg-gray-800/90'
                        : 'text-gray-400 hover:text-white hover:bg-gray-800/50'
                    }`}
                  >
                    {item.label}
                    {active && (
                      <span className="absolute inset-x-2 -bottom-[13px] h-0.5 bg-indigo-500 rounded-full" />
                    )}
                  </button>
                );
              }

              return (
                <div key={item.id} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleDesktopDropdown(item)}
                    aria-expanded={isOpen}
                    className={`relative flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      active || isOpen
                        ? 'text-white bg-gray-800/90'
                        : 'text-gray-400 hover:text-white hover:bg-gray-800/50'
                    }`}
                  >
                    <span>{item.label}</span>
                    <ChevronDownIcon
                      className={`w-3 h-3 opacity-75 transition-transform duration-150 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                    {active && (
                      <span className="absolute inset-x-2 -bottom-[13px] h-0.5 bg-indigo-500 rounded-full" />
                    )}
                  </button>

                  {isOpen && (
                    <div
                      className={`absolute top-full mt-2 min-w-[225px] rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-xl py-1.5 z-50 ${
                        alignRight ? 'right-0' : 'left-0'
                      }`}
                    >
                      {item.children!.map((child) => {
                        const hasNested = !!(child.children && child.children.length > 0);
                        if (hasNested) {
                          const nestedActive = containsPage(child, currentPage);
                          const isNestedOpen = openNestedDropdown === child.id;
                          return (
                            <div
                              key={child.id}
                              className="mt-1 pt-1 border-t border-gray-100 dark:border-gray-700/80"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setOpenNestedDropdown(isNestedOpen ? null : child.id)
                                }
                                aria-expanded={isNestedOpen}
                                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2 text-left text-xs font-medium transition-colors ${
                                  nestedActive
                                    ? 'text-indigo-700 dark:text-indigo-300 font-semibold bg-indigo-50/60 dark:bg-indigo-900/20'
                                    : 'text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/60'
                                }`}
                              >
                                <span className="flex items-center gap-2.5 min-w-0">
                                  <child.icon
                                    className={`w-4 h-4 shrink-0 ${
                                      nestedActive
                                        ? 'text-indigo-600 dark:text-indigo-400'
                                        : 'text-gray-400'
                                    }`}
                                  />
                                  <span className="whitespace-nowrap">
                                    {child.label}
                                  </span>
                                </span>
                                <ChevronDownIcon
                                  className={`w-3 h-3 shrink-0 opacity-70 transition-transform duration-150 ${
                                    isNestedOpen ? 'rotate-180' : ''
                                  }`}
                                />
                              </button>
                              {isNestedOpen && (
                                <div className="mt-0.5 py-0.5 space-y-0.5 bg-gray-50/70 dark:bg-gray-900/40">
                                  {child.children!.map((grandChild) => {
                                    const grandActive = currentPage === grandChild.id;
                                    return (
                                      <button
                                        key={grandChild.id}
                                        type="button"
                                        onClick={() =>
                                          handleNavigate(grandChild.id as Page)
                                        }
                                        className={`w-full flex items-center gap-2.5 pl-8 pr-3.5 py-1.5 text-left text-xs font-medium transition-colors ${
                                          grandActive
                                            ? 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 font-semibold'
                                            : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100/80 dark:hover:bg-gray-700/60'
                                        }`}
                                      >
                                        <grandChild.icon
                                          className={`w-3.5 h-3.5 shrink-0 ${
                                            grandActive
                                              ? 'text-indigo-600 dark:text-indigo-400'
                                              : 'text-gray-400'
                                          }`}
                                        />
                                        <span className="whitespace-nowrap">
                                          {grandChild.label}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        }

                        const childActive = currentPage === child.id;
                        return (
                          <button
                            key={child.id}
                            type="button"
                            onClick={() => handleNavigate(child.id as Page)}
                            className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium transition-colors ${
                              childActive
                                ? 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 font-semibold'
                                : 'text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/60'
                            }`}
                          >
                            <child.icon
                              className={`w-4 h-4 shrink-0 ${
                                childActive
                                  ? 'text-indigo-600 dark:text-indigo-400'
                                  : 'text-gray-400'
                              }`}
                            />
                            <span className="whitespace-nowrap">
                              {child.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          {/* Right: Always-visible Layout Switch + Account Popover */}
          <div className="ml-auto flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleNavLayout}
              title="Alternar para menu lateral (vertical)"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-gray-400 hover:text-white hover:bg-gray-800/80 border border-gray-800 hover:border-gray-700 transition-colors whitespace-nowrap shrink-0"
            >
              <svg
                className="w-3.5 h-3.5 opacity-80"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M4 5a1 1 0 011-1h4a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5zm10 0a1 1 0 011-1h4a1 1 0 011 1v14a1 1 0 01-1 1h-4a1 1 0 01-1-1V5z"
                />
              </svg>
              <span className="hidden 2xl:inline">Menu Lateral</span>
            </button>

            <div className="relative shrink-0" ref={accountRef}>
            <button
              type="button"
              onClick={() => setIsAccountOpen(!isAccountOpen)}
              aria-expanded={isAccountOpen}
              className="flex items-center gap-2 py-1 pl-1 pr-2 rounded-lg hover:bg-gray-800/80 transition-colors"
            >
              <div className="w-7 h-7 rounded-full bg-indigo-600 flex items-center justify-center overflow-hidden shrink-0">
                {currentUser.avatar ? (
                  <img
                    src={currentUser.avatar}
                    alt={currentUser.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-white font-bold text-[11px]">
                    {currentUser.name.substring(0, 2).toUpperCase()}
                  </span>
                )}
              </div>
              <span className="hidden sm:inline text-xs font-semibold text-gray-200 max-w-[110px] truncate">
                {firstName}
              </span>
              <ChevronDownIcon
                className={`w-3 h-3 text-gray-400 transition-transform duration-150 ${
                  isAccountOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {isAccountOpen && (
              <div className="absolute right-0 top-full mt-2 w-60 rounded-xl bg-gray-900 border border-gray-800 shadow-2xl py-2 z-50 text-gray-300">
                <div className="px-3.5 py-2 border-b border-gray-800">
                  <p className="text-xs font-semibold text-white truncate">
                    {currentUser.name}
                  </p>
                  <p className="text-[10px] text-gray-500 truncate">
                    {currentUser.email}
                  </p>
                </div>

                <div className="p-1.5 space-y-0.5">
                  <button
                    type="button"
                    onClick={onToggleDarkMode}
                    aria-pressed={!!currentUser.darkMode}
                    className="w-full flex items-center justify-between py-1.5 px-2.5 rounded-lg text-gray-400 hover:bg-gray-800/70 hover:text-gray-200 transition-colors"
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
                        currentUser.darkMode
                          ? 'bg-indigo-500/80'
                          : 'bg-gray-700/80'
                      }`}
                    >
                      <span
                        className={`h-2.5 w-2.5 rounded-full bg-gray-300 transition-transform ${
                          currentUser.darkMode
                            ? 'translate-x-2.5 bg-white'
                            : 'translate-x-0'
                        }`}
                      />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsAccountOpen(false);
                      onToggleNavLayout();
                    }}
                    className="w-full flex items-center justify-between py-1.5 px-2.5 rounded-lg text-gray-400 hover:bg-gray-800/70 hover:text-gray-200 transition-colors"
                  >
                    <span className="flex items-center gap-2 text-[11px] font-medium">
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
                          d="M4 5a1 1 0 011-1h4a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5zm10 0a1 1 0 011-1h4a1 1 0 011 1v14a1 1 0 01-1 1h-4a1 1 0 01-1-1V5z"
                        />
                      </svg>
                      Usar Menu Lateral
                    </span>
                  </button>

                  <div className="my-1 border-t border-gray-800" />

                  <button
                    type="button"
                    onClick={onLogout}
                    className="w-full flex items-center gap-2 py-1.5 px-2.5 text-[11px] font-bold text-red-400 hover:bg-red-500/10 hover:text-red-300 rounded-lg transition-colors"
                  >
                    <XCircleIcon className="w-4 h-4" />
                    Sair do Sistema
                  </button>
                </div>
              </div>
            )}
            </div>
          </div>
        </div>
      </header>

      {/* Mobile / Compact Slide-Over Navigation Drawer */}
      {isMobileMenuOpen && (
        <div className="fixed inset-0 z-50 xl:hidden print:hidden">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-[1px]"
            onClick={() => setIsMobileMenuOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 w-64 bg-gray-900 text-gray-300 border-r border-gray-800 flex flex-col py-4 px-3 shadow-2xl">
            <div className="flex items-center justify-between px-2 pb-4 border-b border-gray-800">
              <Logo
                variant="light"
                customLogo={companyLogo}
                className="scale-90 origin-left"
              />
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen(false)}
                aria-label="Fechar menu"
                className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800"
              >
                <XCircleIcon className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto py-3 space-y-1 custom-scrollbar">
              {filteredMenuItems.map((item) => {
                const hasChildren = !!(item.children && item.children.length > 0);
                const active = isGroupActive(item);

                if (!hasChildren) {
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavigate(item.id as Page)}
                      className={`w-full flex items-center gap-3 py-2 px-3 rounded-lg text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-gray-800 text-white'
                          : 'text-gray-400 hover:bg-gray-800/60 hover:text-white'
                      }`}
                    >
                      <item.icon className="w-4 h-4 opacity-80" />
                      <span>{item.label}</span>
                    </button>
                  );
                }

                const isGroupOpen = openMobileGroup === item.id;
                return (
                  <div key={item.id}>
                    <button
                      type="button"
                      onClick={() =>
                        setOpenMobileGroup(isGroupOpen ? null : item.id)
                      }
                      className={`w-full flex items-center justify-between py-2 px-3 rounded-lg text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-gray-800 text-white'
                          : 'text-gray-400 hover:bg-gray-800/60 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <item.icon className="w-4 h-4 opacity-80" />
                        <span>{item.label}</span>
                      </span>
                      <ChevronDownIcon
                        className={`w-3 h-3 transition-transform ${
                          isGroupOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isGroupOpen && (
                      <div className="pl-9 mt-1 space-y-0.5">
                        {item.children!.map((child) => {
                          const hasNested = !!(child.children && child.children.length > 0);
                          if (hasNested) {
                            const nestedActive = containsPage(child, currentPage);
                            const isNestedOpen = openMobileNestedGroup === child.id;
                            return (
                              <div key={child.id} className="pt-0.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenMobileNestedGroup(
                                      isNestedOpen ? null : child.id,
                                    )
                                  }
                                  className={`w-full flex items-center justify-between py-1.5 px-2.5 rounded-md text-xs font-medium transition-colors ${
                                    nestedActive
                                      ? 'text-white bg-gray-800/60'
                                      : 'text-gray-300 hover:text-white hover:bg-gray-800/40'
                                  }`}
                                >
                                  <span>{child.label}</span>
                                  <ChevronDownIcon
                                    className={`w-3 h-3 transition-transform ${
                                      isNestedOpen ? 'rotate-180' : ''
                                    }`}
                                  />
                                </button>
                                {isNestedOpen && (
                                  <div className="ml-2.5 pl-2.5 mt-0.5 space-y-0.5 border-l border-gray-800">
                                    {child.children!.map((grandChild) => (
                                      <button
                                        key={grandChild.id}
                                        type="button"
                                        onClick={() =>
                                          handleNavigate(grandChild.id as Page)
                                        }
                                        className={`w-full text-left block py-1.5 px-2.5 rounded-md text-xs font-medium transition-colors ${
                                          currentPage === grandChild.id
                                            ? 'text-indigo-400 bg-gray-800/50'
                                            : 'text-gray-400 hover:text-white'
                                        }`}
                                      >
                                        {grandChild.label}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          }

                          return (
                            <button
                              key={child.id}
                              type="button"
                              onClick={() => handleNavigate(child.id as Page)}
                              className={`w-full text-left block py-1.5 px-2.5 rounded-md text-xs font-medium transition-colors ${
                                currentPage === child.id
                                  ? 'text-indigo-400 bg-gray-800/50'
                                  : 'text-gray-400 hover:text-white'
                              }`}
                            >
                              {child.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>

            <div className="pt-3 border-t border-gray-800 space-y-1.5">
              <button
                type="button"
                onClick={onToggleDarkMode}
                className="w-full flex items-center justify-between py-1.5 px-3 rounded-lg text-gray-400 hover:bg-gray-800/60 hover:text-gray-200 transition-colors"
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
                      currentUser.darkMode
                        ? 'translate-x-2.5 bg-white'
                        : 'translate-x-0'
                    }`}
                  />
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  onToggleNavLayout();
                }}
                className="w-full flex items-center gap-2 py-1.5 px-3 rounded-lg text-[11px] font-medium text-gray-400 hover:bg-gray-800/60 hover:text-gray-200 transition-colors"
              >
                Usar Menu Lateral
              </button>

              <button
                type="button"
                onClick={onLogout}
                className="w-full flex items-center gap-2 py-1.5 px-3 text-[11px] font-black text-red-500 hover:bg-red-500/10 rounded-lg transition-colors"
              >
                <XCircleIcon className="w-4 h-4" />
                Sair do Sistema
              </button>
            </div>
          </aside>
        </div>
      )}
    </>
  );
};

export default TopNavbar;
