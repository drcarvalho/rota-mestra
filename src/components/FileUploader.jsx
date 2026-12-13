import React, { useRef, useState } from 'react';
import { FileSpreadsheet, Upload } from 'lucide-react';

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

            <p className="upload-title">
                {isDragActive ? 'Solte a planilha aqui' : 'Monte sua rota'}
            </p>

            <span className="upload-cta">Enviar planilha</span>

            <p className="upload-subtitle" aria-label="Formatos aceitos">
                CSV ou Excel (Shopee, ML e outros)
            </p>

            <div className="upload-steps-row" aria-hidden="true">
                <span>1. Envie</span>
                <span>2. Otimize</span>
                <span>3. Entregue</span>
            </div>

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
