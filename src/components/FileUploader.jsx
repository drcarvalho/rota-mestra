import React, { useRef, useState } from 'react';
import { ArrowRight, FileSpreadsheet, Upload } from 'lucide-react';

const ACCEPTED_EXTENSIONS = new Set(['csv', 'xlsx', 'xls']);

const FileUploader = ({ onUpload, onValidationError }) => {
    const fileInputRef = useRef(null);
    const [isDragActive, setIsDragActive] = useState(false);

    const openPicker = () => {
        fileInputRef.current?.click();
    };

    const validateAndUpload = (file) => {
        const ext = String(file?.name || '').split('.').pop().toLowerCase();
        if (ACCEPTED_EXTENSIONS.has(ext)) {
            onUpload(file);
        } else {
            onValidationError?.('Formato inválido. Envie CSV, XLSX ou XLS.');
        }
    };

    const handleDragOver = (e) => {
        e.preventDefault();
        if (!isDragActive) setIsDragActive(true);
    };

    const handleDragLeave = (e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
            setIsDragActive(false);
        }
    };

    const handleDrop = (e) => {
        e.preventDefault();
        setIsDragActive(false);
        const file = e.dataTransfer.files?.[0];
        if (file) validateAndUpload(file);
    };

    const handleChange = (e) => {
        const file = e.target.files?.[0];
        if (file) validateAndUpload(file);
        e.target.value = '';
    };

    return (
        <div
            onClick={openPicker}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openPicker();
                }
            }}
            role="button"
            tabIndex={0}
            aria-label="Selecionar arquivo de entregas"
            className={`upload-zone ${isDragActive ? 'upload-zone-active' : ''}`}
        >
            <div className="upload-icon-box" aria-hidden="true">
                {isDragActive ? <FileSpreadsheet size={24} /> : <Upload size={22} />}
            </div>

            <span className="step-pill">Passo 1 de 3</span>

            <p className="upload-title">
                {isDragActive ? 'Solte aqui' : 'Escolha sua planilha'}
            </p>

            <span className="upload-cta btn-guided-cta">
                Enviar planilha <ArrowRight size={17} aria-hidden="true" />
            </span>

            <p className="upload-subtitle" aria-label="Formatos aceitos">
                CSV ou Excel
            </p>

            <input
                type="file"
                ref={fileInputRef}
                className="sr-only"
                accept=".csv,.xlsx,.xls"
                onChange={handleChange}
            />
        </div>
    );
};

export default FileUploader;
